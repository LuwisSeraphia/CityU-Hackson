"""Real official MCP client -> stdio MCP -> existing API -> WS -> Rapier -> ack.

Starts an isolated SQLite API on 127.0.0.1:8197. No cloud model or user DB.
Run from repo root: .venv/bin/python scripts/test-planet-mcp.py
"""
import asyncio
import os
import select
import socket
import subprocess
import tempfile
import time
from pathlib import Path

import httpx
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

ROOT = Path(__file__).resolve().parents[1]
PYTHON = str(ROOT / '.venv/bin/python')
PORT = int(os.getenv('WORLD_TEST_PORT', '8197'))
BASE = f'http://127.0.0.1:{PORT}'
TOKEN = 'isolated-planet-test-token'


async def exercise(env):
    params = StdioServerParameters(command=PYTHON, args=['-m', 'app.domain.world.mcp_server'], cwd=str(ROOT / 'apps/api'), env=env)
    async with stdio_client(params) as (read, write), ClientSession(read, write) as client:
        await client.initialize()
        tools = await client.list_tools()
        assert len(tools.tools) >= 50
        async def call(name, args=None, expect_error=False):
            result = await client.call_tool(name, {'world_id': 'mcp-test', **(args or {})})
            assert bool(result.isError) == expect_error, str(result.content)[:1000]
            return result.structuredContent
        await call('create_planet', {'radius': 30, 'center': [4, -2, 7]})
        office = await call('place_building', {'assetId': 'office', 'name': 'MCP 北部办公室', 'surface': {'latitude': 50, 'longitude': 0}})
        library = await call('place_building', {'assetId': 'library', 'surface': {'latitude': 50, 'longitude': 40}})
        road = await call('create_road', {'fromEntityId': office['data']['id'], 'toEntityId': library['data']['id']})
        assert road['data']['created']
        ball = await call('create_entity', {'id': 'mcp-ball', 'assetId': 'ball', 'surfaceAnchor': {'latitude': -50, 'longitude': 180, 'altitude': 5}})
        await call('set_planet_gravity', {'strength': 1.635})
        # Physics progresses without any Agent/MCP tick calls.
        await asyncio.sleep(.7)
        observed = await call('get_entity', {'entityId': 'mcp-ball'})
        assert observed['data']['surfaceAnchor']['altitude'] < ball['data']['surfaceAnchor']['altitude']-.1
        actor = await call('spawn_character', {'id': 'mcp-kanshan', 'surface': {'latitude': 0, 'longitude': 0}})
        move = await call('move_character', {'entityId': actor['data']['id'], 'surface': {'latitude': 0, 'longitude': 5}, 'speed': 5})
        assert move['data']['status'] == 'moving'
        await asyncio.sleep(1.1)
        actor = await call('get_entity', {'entityId': 'mcp-kanshan'})
        assert actor['data']['character']['navigationStatus'] == 'arrived'
        saved = await call('save_world')
        await call('update_map', {'remove': [office['data']['id']], 'upsert': [{'assetId': 'laboratory', 'kind': 'building', 'surfaceAnchor': {'latitude': -30, 'longitude': -100}}]})
        assert (await call('get_entity', {'entityId': 'mcp-ball'}))['data']['id'] == 'mcp-ball'
        await call('load_world', {'state': saved['data']})
        assert (await call('get_entity', {'entityId': office['data']['id']}))['data']['id'] == office['data']['id']
        replay = {'strength': 2, 'command_id': 'stable-id'}
        one = await call('set_planet_gravity', replay)
        two = await call('set_planet_gravity', replay)
        assert two['replayed'] and one['revision'] == two['revision']
        await call('set_planet_gravity', {'strength': -1}, expect_error=True)
        await call('get_entity', {'entityId': 'missing'}, expect_error=True)
        await call('capture_scene', expect_error=True)  # Headless authority must not fake images.
        with httpx.Client(trust_env=False) as api:
            snapshot = api.get(f'{BASE}/api/v1/worlds/mcp-test', headers={'Authorization': f'Bearer {TOKEN}'}).json()
            assert snapshot['snapshot']['revision'] == one['revision']
            assert snapshot['snapshot']['planet']['gravity'] == 2
        print(f"PASS: {len(tools.tools)} MCP tools; actual Rapier gravity, surface navigation, map updates, save/load, idempotency and errors")


def main():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', PORT))
    with tempfile.TemporaryDirectory(prefix='hackson-mcp-') as temporary:
        env = {**os.environ, 'API_TOKEN': TOKEN, 'DATABASE_URL': f'sqlite:///{temporary}/world.db', 'WORKER_ENABLED': 'false', 'RUNTIME_MODE': 'local_demo', 'WORLD_API_URL': BASE, 'WORLD_TEST_ID': 'mcp-test', 'PYTHONPATH': str(ROOT / 'apps/api')}
        # Test-only Database(testing=True); production continues to use existing Postgres.
        factory = Path(temporary) / 'planet_test_app.py'
        factory.write_text("from app.api.server import create_app\nfrom app.infrastructure.config import settings\nfrom app.infrastructure.db import Database\napp=create_app(settings,database=Database(settings.database_url,testing=True))\n")
        env['PYTHONPATH'] += os.pathsep + temporary
        with open(Path(temporary) / 'api.log', 'w+') as log:
            server = subprocess.Popen([PYTHON, '-m', 'uvicorn', 'planet_test_app:app', '--host', '127.0.0.1', '--port', str(PORT)], cwd=ROOT, env=env, stdout=log, stderr=log)
            authority = None
            try:
                for _ in range(100):
                    try:
                        if httpx.get(f'{BASE}/api/v1/worlds/tools', headers={'Authorization': f'Bearer {TOKEN}'}, trust_env=False).status_code == 200:
                            break
                    except httpx.HTTPError:
                        pass
                    if server.poll() is not None:
                        log.seek(0)
                        raise RuntimeError(log.read())
                    time.sleep(.1)
                else:
                    raise RuntimeError('Test API did not become ready')
                authority = subprocess.Popen(['node', 'scripts/planet-headless-client.mjs'], cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
                assert select.select([authority.stdout], [], [], 10)[0], 'World authority readiness timed out'
                assert authority.stdout.readline().strip() == 'WORLD_READY'
                asyncio.run(exercise(env))
                authority.terminate()
                authority.wait(timeout=5)
                authority = None
                time.sleep(.05)
                with httpx.Client(trust_env=False) as api:
                    offline = api.post(f'{BASE}/api/v1/worlds/mcp-test/commands', headers={'Authorization': f'Bearer {TOKEN}'}, json={'name': 'get_world_state'})
                    assert offline.json()['error']['code'] == 'WORLD_OFFLINE'
                print('PASS: disconnected authority returns WORLD_OFFLINE, never a simulated success')
            finally:
                if authority:
                    authority.terminate()
                    authority.wait(timeout=5)
                server.terminate()
                server.wait(timeout=5)


if __name__ == '__main__':
    main()
