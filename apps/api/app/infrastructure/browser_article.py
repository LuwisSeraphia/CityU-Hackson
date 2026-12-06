"""Read public article pages in a short-lived Chromium context."""

import asyncio
import http.client
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from app.errors import AppError
from app.infrastructure.web import public_connection, public_url

EXTRACT_ARTICLE = Path(__file__).with_name("browser_article.js").read_text(encoding="utf-8")
RESOURCE_TYPES = {"document", "script", "stylesheet", "xhr", "fetch"}
RESPONSE_HEADERS = {
    "content-type", "location", "content-security-policy",
    "access-control-allow-origin", "access-control-allow-credentials",
}
MAX_RESOURCE_BYTES = 2_000_000
MAX_TOTAL_BYTES = 8_000_000


def fetch_resource(url):
    _, connection = public_connection(url, timeout=5, proxy_dns=True)
    try:
        parts = urlsplit(url)
        target = (parts.path or "/") + ("?" + parts.query if parts.query else "")
        connection.request("GET", target, headers={"User-Agent": "Hackson-ArticleReader/1.0"})
        response = connection.getresponse()
        headers = {
            key.lower(): value for key, value in response.getheaders()
            if key.lower() in RESPONSE_HEADERS
        }
        body = response.read(MAX_RESOURCE_BYTES + 1)
        if len(body) > MAX_RESOURCE_BYTES:
            raise AppError("WEB_TOO_LARGE", "网页资源过大。", 422)
        return response.status, headers, body
    finally:
        connection.close()


def fetch_document(url):
    for _ in range(4):
        status, headers, body = fetch_resource(url)
        if status in {301, 302, 303, 307, 308}:
            url = urljoin(url, headers.get("location", ""))
            continue
        if status == 403:
            raise AppError(
                "WEB_ACCESS_DENIED", "目标网站拒绝了自动读取（HTTP 403）。", 403,
            )
        if status != 200:
            raise AppError("WEB_READ_FAILED", f"网页返回 HTTP {status}。", 502)
        if "text/html" not in headers.get("content-type", "").lower():
            raise AppError("WEB_TYPE_UNSUPPORTED", "当前链接没有返回 HTML 网页。", 422)
        return url, (status, headers, body)
    raise AppError("WEB_REDIRECT_LIMIT", "网页重定向次数过多。")


async def read_browser_article(url):
    try:
        public_url(url)
    except ValueError as exc:
        raise AppError("URL_NOT_ALLOWED", "请输入有效的公共网页地址。") from exc

    try:
        from playwright.async_api import Error as PlaywrightError, async_playwright
    except ImportError as exc:
        raise AppError("BROWSER_NOT_INSTALLED", "后端尚未安装 Playwright。", 503) from exc

    requests = total_bytes = 0
    document = None

    async def load(route):
        nonlocal requests, total_bytes
        request = route.request
        if request.method != "GET" or request.resource_type not in RESOURCE_TYPES or requests >= 32:
            await route.abort()
            return
        requests += 1
        try:
            status, headers, body = (
                document if request.is_navigation_request() and request.url == url
                else await asyncio.to_thread(fetch_resource, request.url)
            )
        except (AppError, OSError, ValueError, http.client.HTTPException):
            await route.abort()
            return
        if 300 <= status < 400:
            await route.abort()
            return
        total_bytes += len(body)
        if total_bytes > MAX_TOTAL_BYTES:
            await route.abort()
            return
        await route.fulfill(status=status, headers=headers, body=body)

    try:
        async with asyncio.timeout(25), async_playwright() as runtime:
            url, document = await asyncio.to_thread(fetch_document, url)
            try:
                browser = await runtime.chromium.launch(
                    args=[
                        "--proxy-server=http://127.0.0.1:1",
                        "--proxy-bypass-list=<-loopback>",
                        "--disable-background-networking",
                    ],
                    timeout=8000,
                )
            except PlaywrightError as exc:
                raise AppError(
                    "BROWSER_NOT_READY",
                    "Chromium 无法启动。请在后端环境运行 python -m playwright install chromium --only-shell。",
                    503,
                ) from exc
            try:
                context = await browser.new_context(service_workers="block", accept_downloads=False)
                await context.route("**/*", load)
                page = await context.new_page()
                response = await page.goto(url, wait_until="domcontentloaded", timeout=14000)
                if not response or response.status >= 400:
                    status = response.status if response else "未知"
                    raise AppError("WEB_READ_FAILED", f"网页返回 HTTP {status}。", 502)
                await page.wait_for_function(
                    "() => [...document.querySelectorAll('p, li, blockquote, pre')].some(node => node.innerText.trim() && node.getClientRects().length)",
                    timeout=5000,
                )
                article = await page.evaluate(EXTRACT_ARTICLE)
                public_url(page.url)
                if not article or not article["text"]:
                    raise AppError("WEB_ARTICLE_EMPTY", "页面中没有找到可读取的文章正文。", 422)
                return {**article, "key": page.url}
            finally:
                await browser.close()
    except (TimeoutError, PlaywrightError, OSError, http.client.HTTPException, ValueError) as exc:
        raise AppError("WEB_READ_FAILED", "网页无法打开或读取超时。", 502) from exc
