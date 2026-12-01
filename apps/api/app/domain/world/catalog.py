import json
from pathlib import Path

from jsonschema import Draft202012Validator
from app.errors import AppError

CATALOG_PATH = Path(__file__).resolve().parents[5] / 'packages/tree-js/src/commands/catalog.json'
CATALOG = json.loads(CATALOG_PATH.read_text())
TOOLS = {tool['name']: tool for tool in CATALOG['tools']}


def validate_command(name, arguments):
    if name not in TOOLS:
        raise AppError('UNKNOWN_COMMAND', '未实现的世界指令。', 422)
    schema = {**TOOLS[name]['inputSchema'], '$defs': CATALOG['$defs']}
    errors = sorted(Draft202012Validator(schema).iter_errors(arguments), key=lambda e: str(e.path))
    if errors:
        raise AppError('INVALID_WORLD_ARGUMENT', errors[0].message[:500], 422)
    # JSON must not contain NaN/Infinity, which jsonschema numbers alone allow.
    try:
        json.dumps(arguments, allow_nan=False)
    except ValueError as exc:
        raise AppError('INVALID_WORLD_ARGUMENT', '数字必须为有限值。', 422) from exc


def mcp_schema(tool):
    schema = {**tool['inputSchema'], '$defs': CATALOG['$defs']}
    schema['properties'] = {**schema['properties'], 'world_id': {'type': 'string', 'minLength': 1, 'maxLength': 64}, 'command_id': {'type': 'string', 'minLength': 1, 'maxLength': 128}, 'expected_revision': {'type': 'integer', 'minimum': 0}}
    schema['required'] = [*schema.get('required', []), 'world_id']
    return schema
