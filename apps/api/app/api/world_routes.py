from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from pydantic import Field
from app.validation import Strict
from app.errors import AppError
from app.domain.world.catalog import CATALOG
from app.domain.world.bridge import WorldHub


class WorldCommand(Strict):
    name: str = Field(min_length=1, max_length=64)
    arguments: dict = Field(default_factory=dict)
    command_id: str | None = Field(default=None, min_length=1, max_length=128)
    expected_revision: int | None = Field(default=None, ge=0)


def router(hub: WorldHub, ready):
    api = APIRouter(prefix='/api/v1/worlds', tags=['planet-world'])

    @api.get('/tools')
    def tools(owner=Depends(ready)):
        return CATALOG

    @api.get('/runs/{run_id}/tools')
    def run_tools(run_id: str, owner=Depends(ready)):
        from app.infrastructure.db import Run, ToolExecution, owned
        with hub.state['db'].session() as db:
            run = owned(db, Run, run_id, owner)
            rows = db.query(ToolExecution).filter_by(owner=owner, run_id=run_id, name='world_command').all()
            return {'worldId': run.data.get('world_id'), 'items': [
                {'id': row.call_id, 'name': row.name, 'status': row.status, 'input': row.result.get('input'), 'output': row.result.get('output'), 'elapsed': row.elapsed}
                for row in rows
            ]}

    @api.post('/{world_id}/ticket')
    def ticket(world_id: str, owner=Depends(ready)):
        if len(world_id) > 64:
            raise AppError('INVALID_WORLD_ID', 'World ID 过长。', 422)
        return {'ticket': hub.ticket(owner, world_id), 'expiresIn': 60}

    @api.get('/{world_id}')
    def snapshot(world_id: str, owner=Depends(ready)):
        return hub.read(owner, world_id)

    @api.post('/{world_id}/commands')
    async def command(world_id: str, body: WorldCommand, owner=Depends(ready)):
        return await hub.submit(owner, world_id, body.name, body.arguments, body.command_id, body.expected_revision)

    @api.websocket('/{world_id}/connect')
    async def connect(websocket: WebSocket, world_id: str, ticket: str = ''):
        try:
            owner = hub.consume(ticket, world_id)
        except AppError:
            await websocket.close(code=4401)
            return
        try:
            await hub.connect(owner, world_id, websocket)
        except WebSocketDisconnect:
            pass
        except AppError as error:
            await websocket.close(code=4400, reason=error.message[:100])
    return api
