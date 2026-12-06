"""Read one Chrome tab that the user shares through the official Playwright Extension."""

import asyncio
import json
import os
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from pydantic import BaseModel, Field

from app.errors import AppError
from app.infrastructure.browser_article import EXTRACT_ARTICLE

ROOT = Path(__file__).resolve().parents[4]
MCP_ENTRY = ROOT / "node_modules" / "@playwright" / "mcp" / "cli.js"


class BrowserImage(BaseModel):
    url: str = Field(max_length=2048)
    alt: str = Field(max_length=200)
    caption: str = Field(max_length=500)
    after: int | None = Field(default=None, ge=0, le=100000)


class BrowserClip(BaseModel):
    key: str = Field(max_length=8192)
    title: str = Field(min_length=1, max_length=120)
    author: str = Field(max_length=120)
    text: str = Field(max_length=100000)
    images: list[BrowserImage] = Field(max_length=30)


def desktop_node(settings):
    is_wsl = shutil.which("wslpath") is not None
    executable = settings.playwright_desktop_node or shutil.which("node.exe" if is_wsl else "node")
    if not executable and is_wsl:
        candidate = Path("/mnt/c/Program Files/nodejs/node.exe")
        if candidate.is_file():
            executable = str(candidate)
    if not executable:
        raise AppError(
            "DESKTOP_BROWSER_NOT_CONFIGURED",
            "找不到桌面 Node.js。请在后端 .env 配置 PLAYWRIGHT_DESKTOP_NODE。",
            503,
        )
    return executable


def node_path(path):
    if shutil.which("wslpath"):
        return subprocess.check_output(["wslpath", "-w", str(path)], text=True, timeout=5).strip()
    return str(path)


def desktop_parameters(settings):
    if not MCP_ENTRY.is_file():
        raise AppError("DESKTOP_BROWSER_NOT_CONFIGURED", "请先在 Hackson 目录运行 npm install。", 503)
    executable = desktop_node(settings)
    cli = node_path(MCP_ENTRY)
    args = [
        cli, "--extension", "--browser", "chrome", "--snapshot-mode", "none",
        "--codegen", "none", "--no-webmcp", "--no-tab-group", "--cdp-timeout", "95000",
    ]
    if settings.playwright_chrome_profile:
        args.extend(["--profile-dir-name", settings.playwright_chrome_profile])
    return StdioServerParameters(
        command=executable, args=args, cwd=ROOT,
        # Keep interactive tab approval enabled even if the shell has a separate MCP credential.
        env={"PLAYWRIGHT_MCP_EXTENSION_TOKEN": ""},
    )


def capture_script(expand):
    return f"""async () => {{
      if (!['http:', 'https:'].includes(location.protocol)
          || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return null;
      if (document.querySelector('.SignFlowModal, .Captcha, #captcha')) return null;
      if ({json.dumps(expand)}) {{
        const candidates = [...document.querySelectorAll('article button, main button, [itemprop="articleBody"] button')];
        const button = candidates.find(item => !item.disabled && item.getClientRects().length
          && /^(展开全文|阅读全文|显示全文|read more|show full article)$/i.test(item.innerText.trim()));
        if (button) {{ button.click(); await new Promise(resolve => setTimeout(resolve, 800)); }}
      }}
      const article = ({EXTRACT_ARTICLE})();
      return article?.text ? {{ ...article, key: location.href }} : null;
    }}"""


def parse_capture(reply):
    rendered = "\n".join(item.text for item in reply.content if item.type == "text")
    if reply.isError:
        lowered = rendered.lower()
        if "extension" in lowered and any(word in lowered for word in ("install", "not found", "detect")):
            raise AppError(
                "DESKTOP_EXTENSION_REQUIRED", "请在正在使用的 Chrome 安装官方 Playwright Extension。", 503,
            )
        raise AppError(
            "DESKTOP_BROWSER_CONNECT_FAILED",
            "没有连上原文标签页。请在 Playwright 连接页选择文章并批准后重试。",
            502,
        )
    try:
        output = rendered.split("### Result", 1)[1].lstrip()
        data, _ = json.JSONDecoder().raw_decode(output)
        if data is None:
            raise AppError("DESKTOP_NO_ARTICLE", "没有读到正文。请在授权页面打开文章并确认正文可见。", 422)
        clip = BrowserClip.model_validate(data)
        url = urlsplit(clip.key)
        if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password or not clip.text.strip():
            raise ValueError("Invalid article")
    except (IndexError, ValueError) as exc:
        raise AppError("DESKTOP_INVALID_ARTICLE", "浏览器返回的文章格式不完整。", 422) from exc
    return clip.model_dump(exclude_none=True)


async def read_desktop_article(settings, *, expand=False):
    try:
        params = await asyncio.to_thread(desktop_parameters, settings)
        async with asyncio.timeout(105):
            with open(os.devnull, "w") as diagnostics:
                async with stdio_client(params, errlog=diagnostics) as (read, write):
                    async with ClientSession(read, write) as session:
                        await session.initialize()
                        reply = await session.call_tool("browser_evaluate", {"function": capture_script(expand)})
            return parse_capture(reply)
    except AppError:
        raise
    except TimeoutError as exc:
        raise AppError("DESKTOP_BROWSER_TIMEOUT", "等待 Chrome 授权超时。请选择原文标签页并重新发送。", 504) from exc
    except Exception as exc:
        raise AppError(
            "DESKTOP_BROWSER_CONNECT_FAILED",
            "无法启动 Playwright。本机需安装 Node.js 和官方 Playwright Extension，并保持 Chrome 打开。",
            503,
        ) from exc
