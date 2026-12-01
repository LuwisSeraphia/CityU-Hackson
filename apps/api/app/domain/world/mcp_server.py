"""Official MCP stdio transport. All tools wait for the existing API/browser ack."""
import asyncio
import json
import os
from urllib.parse import quote
import httpx
from mcp.server import Server
from mcp.server.stdio import stdio_server
from mcp import types
from app.infrastructure.config import settings
from app.domain.world.catalog import CATALOG, mcp_schema

server = Server('hackson-planet')


@server.list_tools()
async def list_tools():
    return [types.Tool(name=t['name'], description=t['description'], inputSchema=mcp_schema(t)) for t in CATALOG['tools']]


@server.call_tool()
async def call_tool(name, arguments):
    args = dict(arguments)
    world_id = quote(args.pop('world_id'), safe='')
    command_id = args.pop('command_id', None)
    expected_revision = args.pop('expected_revision', None)
    base_url = os.getenv('WORLD_API_URL', 'http://127.0.0.1:8000')
    try:
        async with httpx.AsyncClient(timeout=35, trust_env=False) as client:
            response = await client.post(f'{base_url}/api/v1/worlds/{world_id}/commands', headers={'Authorization': 'Bearer ' + settings.api_token.get_secret_value()}, json={'name': name, 'arguments': args, 'command_id': command_id, 'expected_revision': expected_revision})
            result = response.json()
            if response.is_error:
                result = {'ok': False, **result}
    except (httpx.HTTPError, ValueError) as error:
        result = {'ok': False, 'error': {'code': 'WORLD_API_UNAVAILABLE', 'message': str(error)}}
    content = [types.TextContent(type='text', text=json.dumps(result, ensure_ascii=False))]
    if result.get('ok') and name == 'capture_scene':
        data_url = result['data']['dataUrl']
        content.append(types.ImageContent(type='image', data=data_url.split(',', 1)[1], mimeType='image/png'))
    return types.CallToolResult(content=content, structuredContent=result, isError=not result.get('ok', False))


async def main():
    async with stdio_server() as (read, write):
        await server.run(read, write, server.create_initialization_options())


if __name__ == '__main__':
    asyncio.run(main())
