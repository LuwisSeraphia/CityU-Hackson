import json
from types import SimpleNamespace

import pytest

from app.errors import AppError
from app.infrastructure.desktop_browser import capture_script, parse_capture


def mcp_response(text, error=False):
    return SimpleNamespace(isError=error, content=[SimpleNamespace(type="text", text=text)])


def test_mcp_capture_reads_the_result_section_and_excludes_debug_output():
    clip = {
        "key": "https://example.com/article", "title": "Article", "text": "Visible text.",
        "author": "", "images": [],
    }
    output = f"### Result\n{json.dumps(clip)}\n### Page\nDebug info"
    assert parse_capture(mcp_response(output)) == clip


def test_mcp_capture_handles_missing_extension():
    with pytest.raises(AppError) as error:
        parse_capture(mcp_response("Extension is not installed", error=True))
    assert error.value.code == "DESKTOP_EXTENSION_REQUIRED"


def test_mcp_capture_rejects_empty_or_non_web_tabs():
    with pytest.raises(AppError) as empty:
        parse_capture(mcp_response("### Result\nnull"))
    assert empty.value.code == "DESKTOP_NO_ARTICLE"
    clip = {"key": "file:///secret", "title": "Private", "text": "Text", "author": "", "images": []}
    with pytest.raises(AppError) as invalid:
        parse_capture(mcp_response("### Result\n" + json.dumps(clip)))
    assert invalid.value.code == "DESKTOP_INVALID_ARTICLE"


def test_expansion_is_opt_in():
    assert "if (false)" in capture_script(False)
    assert "if (true)" in capture_script(True)
