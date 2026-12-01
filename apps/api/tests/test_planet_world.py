"""World bridge contract: actual ack, owner scope, persistence and failure paths."""
import asyncio
import pytest
from fastapi.testclient import TestClient
from app.config import Settings
from app.db import Database
from app.main import create_app
from app.domain.world.bridge import WorldHub
from app.domain.world.catalog import CATALOG, mcp_schema, validate_command
from app.errors import AppError
from starlette.websockets import WebSocketDisconnect


def snapshot(revision=0):
    return {'schemaVersion': 1, 'worldId': 'test-planet', 'revision': revision, 'entities': [], 'planet': {'radius': 30}}


class Socket:
    """A transport stub; engine execution is covered by the real Node/MCP test."""
    def __init__(self):
        self.incoming = asyncio.Queue()
        self.outgoing = asyncio.Queue()

    async def accept(self):
        pass

    async def send_json(self, packet):
        await self.outgoing.put(packet)

    async def receive_json(self):
        result = await self.incoming.get()
        if result is None:
            raise WebSocketDisconnect()
        return result


async def session(hub):
    socket = Socket()
    task = asyncio.create_task(hub.connect('a', 'test-planet', socket))
    hello = await socket.outgoing.get()
    await socket.incoming.put({'type': 'ready', 'sessionId': hello['sessionId'], 'snapshot': snapshot()})
    await socket.outgoing.get()
    return socket, task, hello['sessionId']


async def close(socket, task):
    await socket.incoming.put(None)
    with pytest.raises(WebSocketDisconnect):
        await task


def test_catalog_and_http_auth_offline():
    db = Database('sqlite://', testing=True)
    settings = Settings(api_token='test', owner_id='a', worker_enabled=False, _env_file=None)
    with TestClient(create_app(settings, database=db)) as client:
        assert client.get('/api/v1/worlds/tools').status_code == 401
        client.headers['Authorization'] = 'Bearer test'
        assert len(client.get('/api/v1/worlds/tools').json()['tools']) >= 50
        response = client.post('/api/v1/worlds/test-planet/commands', json={'name': 'set_planet_gravity', 'arguments': {'strength': 1.635}})
        assert response.status_code == 409
        assert response.json()['error']['code'] == 'WORLD_OFFLINE'
        invalid = client.post('/api/v1/worlds/test-planet/commands', json={'name': 'set_planet_gravity', 'arguments': {'strength': -1}})
        assert invalid.status_code == 422
    for tool in CATALOG['tools']:
        assert 'world_id' in mcp_schema(tool)['required']
    with pytest.raises(AppError):
        validate_command('flatten_terrain', {})


def test_ack_idempotency_owner_scope_and_persistence():
    async def run():
        db = Database('sqlite://', testing=True)
        db.migrate()
        hub = WorldHub({'db': db}, timeout=.2)
        socket, task, sid = await session(hub)
        async def submit():
            return await hub.submit('a', 'test-planet', 'set_planet_gravity', {'strength': 1.635}, 'cmd-1')
        first = asyncio.create_task(submit())
        retry = asyncio.create_task(submit())
        packet = await socket.outgoing.get()
        assert packet['expectedRevision'] == 0
        assert not first.done()
        result = {'ok': True, 'worldId': 'test-planet', 'commandId': 'cmd-1', 'revision': 1, 'data': {'gravity': 1.635}}
        await socket.incoming.put({'type': 'result', 'sessionId': sid, 'commandId': 'cmd-1', 'result': result, 'snapshot': snapshot(1)})
        assert (await first)['ok']
        assert (await retry)['replayed']
        assert hub.read('a', 'test-planet')['snapshot']['revision'] == 1
        assert hub.read('other', 'test-planet')['snapshot'] is None
        with pytest.raises(AppError, match='不同参数'):
            await hub.submit('a', 'test-planet', 'set_planet_gravity', {'strength': 2}, 'cmd-1')
        await close(socket, task)
        assert not hub.read('a', 'test-planet')['connected']
        assert (await submit())['replayed']  # Historical receipt, explicitly labelled.
    asyncio.run(run())


def test_timeout_disconnect_ticket_and_invalid_ack():
    async def run():
        db = Database('sqlite://', testing=True)
        db.migrate()
        hub = WorldHub({'db': db}, timeout=.02)
        ticket = hub.ticket('a', 'test-planet')
        assert hub.consume(ticket, 'test-planet') == 'a'
        with pytest.raises(AppError):
            hub.consume(ticket, 'test-planet')
        socket, task, sid = await session(hub)
        with pytest.raises(AppError) as timeout:
            await hub.submit('a', 'test-planet', 'get_world_state', {}, 'timeout')
        assert timeout.value.code == 'WORLD_COMMAND_TIMEOUT'
        with pytest.raises(AppError) as offline:
            await hub.submit('a', 'test-planet', 'get_world_state', {}, 'after')
        assert offline.value.code == 'WORLD_OFFLINE'
        await close(socket, task)
        socket, task, sid = await session(hub)
        pending = asyncio.create_task(hub.submit('a', 'test-planet', 'get_world_state', {}, 'disconnect'))
        await socket.outgoing.get()
        await close(socket, task)
        with pytest.raises(AppError) as disconnected:
            await pending
        assert disconnected.value.code == 'WORLD_DISCONNECTED'
        socket, task, sid = await session(hub)
        pending = asyncio.create_task(hub.submit('a', 'test-planet', 'set_planet_gravity', {'strength': 2}, 'bad-ack'))
        await socket.outgoing.get()
        await socket.incoming.put({'type': 'result', 'sessionId': sid, 'commandId': 'bad-ack', 'result': {'ok': True, 'worldId': 'test-planet', 'commandId': 'bad-ack', 'revision': 99}, 'snapshot': snapshot(99)})
        with pytest.raises(AppError) as invalid:
            await task
        assert invalid.value.code == 'INVALID_EXECUTION_REVISION'
        with pytest.raises(AppError):
            await pending
    asyncio.run(run())

def test_existing_agent_runtime_binds_world_and_records_actual_tool_result():
    import json
    import time
    from test_memory import FakeProvider

    class WorldProvider(FakeProvider):
        async def chat(self, messages, **kwargs):
            if messages[-1]['role'] == 'tool':
                result = json.loads(messages[-1]['content'])
                assert result['ok'] and result['data']['gravity'] == 1.635
                return {'role': 'assistant', 'content': '浏览器已确认重力为 1.635。'}
            assert '当前世界 world_id=test-planet' in messages[0]['content']
            return {'role': 'assistant', 'content': None, 'tool_calls': [{'id': 'gravity-call', 'type': 'function', 'function': {'name': 'world_command', 'arguments': json.dumps({'world_id': 'test-planet', 'name': 'set_planet_gravity', 'arguments': {'strength': 1.635}})}}]}

    db = Database('sqlite://', testing=True)
    settings = Settings(api_token='test', owner_id='a', worker_enabled=False, _env_file=None)
    with TestClient(create_app(settings, database=db, provider=WorldProvider()), headers={'Authorization': 'Bearer test'}) as client:
        ticket = client.post('/api/v1/worlds/test-planet/ticket').json()['ticket']
        with client.websocket_connect(f'/api/v1/worlds/test-planet/connect?ticket={ticket}') as ws:
            sid = ws.receive_json()['sessionId']
            ws.send_json({'type': 'ready', 'sessionId': sid, 'snapshot': snapshot()})
            ws.receive_json()
            conversation = client.post('/api/v1/conversations', json={}).json()['id']
            run_id = client.post('/api/v1/agent/runs', json={'conversation_id': conversation, 'text': '降低重力', 'world_id': 'test-planet', 'request_id': 'world-run', 'memory_policy_override': 'skip'}).json()['run_id']
            packet = ws.receive_json()
            assert packet['name'] == 'set_planet_gravity'
            result = {'ok': True, 'worldId': 'test-planet', 'commandId': packet['commandId'], 'revision': 1, 'data': {'gravity': 1.635}}
            ws.send_json({'type': 'result', 'sessionId': sid, 'commandId': packet['commandId'], 'result': result, 'snapshot': snapshot(1)})
            for _ in range(100):
                status = client.get(f'/api/v1/agent/runs/{run_id}').json()
                if status['status'] != 'RUNNING':
                    break
                time.sleep(.01)
            assert status['status'] == 'SUCCEEDED', status
            log = client.get(f'/api/v1/worlds/runs/{run_id}/tools').json()['items'][0]
            assert log['input']['arguments']['strength'] == 1.635
            assert log['output']['data']['gravity'] == 1.635
            assert '浏览器已确认' in client.get(f'/api/v1/conversations/{conversation}').json()['messages'][-1]['text']
