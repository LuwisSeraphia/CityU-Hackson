import asyncio
import hashlib
import json
import secrets
import time
from dataclasses import dataclass, field
from uuid import uuid4

from app.errors import AppError
from app.domain.world.catalog import TOOLS, validate_command
from app.domain.world.models import WorldRecord, WorldReceipt


def validate_snapshot(snapshot, world_id):
    if not isinstance(snapshot, dict) or snapshot.get('schemaVersion') != 1 or snapshot.get('worldId') != world_id:
        raise AppError('INVALID_WORLD_SNAPSHOT', '世界快照标识或版本无效。', 422)
    if not isinstance(snapshot.get('revision'), int) or snapshot['revision'] < 0 or not isinstance(snapshot.get('entities'), list) or len(snapshot['entities']) > 500:
        raise AppError('INVALID_WORLD_SNAPSHOT', '世界版本或实体数量无效。', 422)
    try:
        data = json.dumps(snapshot, allow_nan=False)
    except (ValueError, TypeError) as exc:
        raise AppError('INVALID_WORLD_SNAPSHOT', '世界快照包含无效数据。', 422) from exc
    if len(data.encode()) > 12_000_000:
        raise AppError('WORLD_TOO_LARGE', '世界快照超过 12MB。', 413)
    return snapshot


@dataclass
class WorldSession:
    socket: object
    session_id: str
    revision: int = 0
    ready: bool = False
    snapshot: dict = field(default_factory=dict)
    pending: dict = field(default_factory=dict)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class WorldHub:
    def __init__(self, state, timeout=15):
        self.state, self.timeout = state, timeout
        self.sessions = {}
        self.tickets = {}

    def ticket(self, owner, world_id):
        self.tickets = {k: v for k, v in self.tickets.items() if v[2] > time.monotonic()}
        token = secrets.token_urlsafe(32)
        self.tickets[token] = (owner, world_id, time.monotonic() + 60)
        return token

    def consume(self, token, world_id):
        item = self.tickets.pop(token, None)
        if not item or item[1] != world_id or item[2] < time.monotonic():
            raise AppError('WORLD_TICKET_INVALID', '世界连接票据无效或过期。', 401)
        return item[0]

    def persist(self, owner, snapshot):
        db = self.state.get('db')
        if not db:
            raise AppError('DATABASE_UNAVAILABLE', '世界存储尚未连接。', 503)
        with db.session() as session:
            row = session.get(WorldRecord, (owner, snapshot['worldId']))
            if not row:
                row = WorldRecord(owner=owner, world_id=snapshot['worldId'], revision=snapshot['revision'], snapshot=snapshot)
                session.add(row)
            else:
                row.revision, row.snapshot = snapshot['revision'], snapshot

    def read(self, owner, world_id):
        with self.state['db'].session() as db:
            row = db.get(WorldRecord, (owner, world_id))
            active = self.sessions.get((owner, world_id))
            return {'connected': bool(active and active.ready), 'sessionId': active.session_id if active else None, 'source': 'saved', 'snapshot': row.snapshot if row else None}

    async def connect(self, owner, world_id, socket):
        key = (owner, world_id)
        if key in self.sessions:
            await socket.close(code=4409, reason='世界已有权威浏览器实例')
            return
        await socket.accept()
        active = WorldSession(socket=socket, session_id=str(uuid4()))
        self.sessions[key] = active
        await socket.send_json({'type': 'session', 'worldId': world_id, 'sessionId': active.session_id})
        try:
            while True:
                message = await socket.receive_json()
                if message.get('sessionId') != active.session_id:
                    raise AppError('SESSION_MISMATCH', '世界会话标识不匹配。', 409)
                kind = message.get('type')
                if kind in ('ready', 'snapshot'):
                    snapshot = validate_snapshot(message.get('snapshot'), world_id)
                    if kind == 'snapshot' and snapshot['revision'] < active.revision:
                        continue
                    self.persist(owner, snapshot)
                    active.snapshot, active.revision = snapshot, snapshot['revision']
                    if kind == 'ready':
                        active.ready = True
                        await socket.send_json({'type': 'connected', 'sessionId': active.session_id, 'revision': active.revision})
                elif kind == 'result':
                    pending = active.pending.get(message.get('commandId'))
                    if not pending:
                        continue
                    result = message.get('result')
                    if not isinstance(result, dict) or result.get('commandId') != message['commandId'] or result.get('worldId') != world_id:
                        raise AppError('INVALID_EXECUTION_RESULT', '执行回执标识无效。', 422)
                    if result.get('ok'):
                        snapshot = validate_snapshot(message.get('snapshot'), world_id)
                        target_revision = pending['revision'] + int(TOOLS[pending['name']]['mutates'])
                        if result.get('revision') != target_revision or snapshot['revision'] < target_revision:
                            raise AppError('INVALID_EXECUTION_REVISION', '执行回执与世界版本不一致。', 409)
                        self.persist(owner, snapshot)
                        active.snapshot, active.revision = snapshot, snapshot['revision']
                    with self.state['db'].session() as db:
                        db.add(WorldReceipt(owner=owner, world_id=world_id, command_id=message['commandId'], fingerprint=pending['fingerprint'], result=result))
                    active.pending.pop(message['commandId'], None)
                    active.ready = True
                    if not pending['future'].done():
                        pending['future'].set_result(result)
        finally:
            if self.sessions.get(key) is active:
                self.sessions.pop(key)
            for pending in active.pending.values():
                if not pending['future'].done():
                    pending['future'].set_exception(AppError('WORLD_DISCONNECTED', '浏览器断线，无法确认指令执行。', 409))
                    pending['future'].exception()  # May have no waiter after a timeout.

    async def submit(self, owner, world_id, name, arguments, command_id=None, expected_revision=None):
        validate_command(name, arguments)
        command_id = command_id or str(uuid4())
        fingerprint = hashlib.sha256(json.dumps({'name': name, 'arguments': arguments, 'expected_revision': expected_revision}, sort_keys=True, allow_nan=False).encode()).hexdigest()
        with self.state['db'].session() as db:
            prior = db.get(WorldReceipt, (owner, world_id, command_id))
            if prior:
                if prior.fingerprint != fingerprint:
                    raise AppError('IDEMPOTENCY_CONFLICT', '指令编号已用于不同参数。', 409)
                return {**prior.result, 'replayed': True}
        active = self.sessions.get((owner, world_id))
        if not active or not active.ready:
            raise AppError('WORLD_OFFLINE', '没有已就绪的权威浏览器，指令未执行。', 409)
        async with active.lock:
            # Concurrent retries may both pass the first receipt lookup.
            with self.state['db'].session() as db:
                prior = db.get(WorldReceipt, (owner, world_id, command_id))
                if prior:
                    if prior.fingerprint != fingerprint:
                        raise AppError('IDEMPOTENCY_CONFLICT', '指令编号已用于不同参数。', 409)
                    return {**prior.result, 'replayed': True}
            if self.sessions.get((owner, world_id)) is not active or not active.ready:
                raise AppError('WORLD_OFFLINE', '浏览器已离线或有未确认指令。', 409)
            if command_id in active.pending:
                raise AppError('COMMAND_PENDING', '该指令尚未得到确认，请查询回执。', 409)
            revision = active.revision if expected_revision is None else expected_revision
            future = asyncio.get_running_loop().create_future()
            active.pending[command_id] = {'future': future, 'fingerprint': fingerprint, 'revision': revision, 'name': name}
            await active.socket.send_json({'type': 'command', 'sessionId': active.session_id, 'worldId': world_id, 'commandId': command_id, 'name': name, 'args': arguments, 'expectedRevision': revision})
            try:
                return await asyncio.wait_for(asyncio.shield(future), timeout=self.timeout)
            except asyncio.TimeoutError as exc:
                active.ready = False
                raise AppError('WORLD_COMMAND_TIMEOUT', f'浏览器未在时限内确认指令 {command_id}；结果不确定，禁止视为成功。', 504) from exc
