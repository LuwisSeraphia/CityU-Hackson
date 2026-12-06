import asyncio

import pytest

from app.errors import AppError
from app.infrastructure import browser_article, web


def test_private_navigation_is_rejected_before_connecting():
    with pytest.raises(AppError, match="内部"):
        browser_article.fetch_document("http://localhost/article")


def test_redirect_is_revalidated(monkeypatch):
    fetch = browser_article.fetch_resource
    def response(url):
        if url == "https://example.com/":
            return 302, {"location": "http://localhost/article"}, b""
        return fetch(url)

    monkeypatch.setattr(browser_article, "fetch_resource", response)
    with pytest.raises(AppError, match="内部"):
        browser_article.fetch_document("https://example.com/")


def test_fake_dns_resolution_still_rejects_private_addresses(monkeypatch):
    fake_dns = [(None, None, None, None, ("198.18.2.31", 443))]
    monkeypatch.setattr(web.socket, "getaddrinfo", lambda *args, **kwargs: fake_dns)
    monkeypatch.setattr(web, "resolve_proxy_dns", lambda host: {"127.0.0.1"})
    with pytest.raises(AppError, match="内部"):
        web.public_connection("https://example.com/", proxy_dns=True)


def test_chromium_extracts_rendered_article(monkeypatch):
    html = b"""<title>Browser fixture</title><article id="story"></article>
    <script>
      setTimeout(() => {
        document.querySelector('#story').innerHTML =
          '<h1>Browser fixture</h1><p>Rendered text.</p><img src="/figure.jpg" alt="Figure">';
      }, 100);
    </script>"""
    monkeypatch.setattr(browser_article, "fetch_resource", lambda url: (
        200, {"content-type": "text/html; charset=utf-8"}, html,
    ))
    pytest.importorskip("playwright")
    try:
        article = asyncio.run(browser_article.read_browser_article("https://example.com/story"))
    except AppError as error:
        if error.code == "BROWSER_NOT_READY":
            pytest.skip("Playwright Chromium is not installed in this environment")
        raise
    assert "Rendered text." in article["text"]
    assert article["images"] == [{
        "url": "https://example.com/figure.jpg", "alt": "Figure", "caption": "", "after": len(article["text"]),
    }]


def test_upstream_forbidden_is_reported_as_access_denied(monkeypatch):
    monkeypatch.setattr(browser_article, "fetch_resource", lambda url: (403, {}, b""))
    with pytest.raises(AppError) as error:
        browser_article.fetch_document("https://example.com/")
    assert error.value.code == "WEB_ACCESS_DENIED"
    assert error.value.status == 403
