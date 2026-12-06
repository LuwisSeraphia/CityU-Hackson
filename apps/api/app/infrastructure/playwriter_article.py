"""Import an article from a tab explicitly shared with the local Playwriter relay."""

import asyncio
import json
import re
from urllib.parse import urlsplit

from app.errors import AppError
from app.infrastructure.desktop_browser import BrowserClip, ROOT, desktop_node, node_path

READER = ROOT / "apps" / "api" / "app" / "infrastructure" / "playwriter_article.mjs"


async def read_playwriter_article(settings, url, token):
    try:
        target = urlsplit(url)
        if (target.scheme not in ("http", "https") or not target.hostname or
                target.username or target.password or not re.fullmatch(r"[!-~]{1,256}", token)):
            raise ValueError()
    except ValueError:
        raise AppError("PLAYWRITER_INVALID_INPUT", "请填写文章的完整网址和有效的 Playwriter 令牌。", 422) from None

    process = None
    try:
        executable = await asyncio.to_thread(desktop_node, settings)
        script = await asyncio.to_thread(node_path, READER)
        async with asyncio.timeout(14):
            process = await asyncio.create_subprocess_exec(
                executable, script, cwd=ROOT, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
            )
            output, _ = await process.communicate(
                json.dumps(
                    {"url": url, "token": token, "cdpUrl": settings.playwriter_cdp_url}
                ).encode()
            )
        result = json.loads(output)
        if "clip" in result:
            return BrowserClip.model_validate(result["clip"]).model_dump(exclude_none=True)
        if result.get("error") == "TAB_NOT_SHARED":
            raise AppError("PLAYWRITER_TAB_NOT_SHARED", "未找到这个标签页。请在原文页启用 Playwriter，再复制地址栏的完整网址。", 404)
        if result.get("error") == "NO_ARTICLE":
            raise AppError("PLAYWRITER_NO_ARTICLE", "此标签页未找到可读取的正文。", 422)
    except (OSError, TimeoutError, ValueError):
        pass
    finally:
        if process is not None and process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            await process.wait()

    raise AppError("PLAYWRITER_CONNECT_FAILED", "无法连接本机 Playwriter。请检查 Chrome 扩展、Windows 中继和令牌。", 502)
