import json

import pytest
from fastapi.testclient import TestClient

from app.api.server import create_app
from app.infrastructure.config import Settings

URL = "/api/knowledge/reconnect"
HEADERS = {"Authorization": "Bearer reading-test"}
BODY = {"requestId": "sample", "title": "夜空", "excerpt": "我们记录了月相变化。"}
RESULT = {"recap": "记录月相", "questions": ["如何解释变化？"], "nextStep": "留意观察周期。"}


class Provider:
    def __init__(self, content=None):
        self.content = json.dumps(RESULT) if content is None else content
        self.calls = []

    async def chat(self, messages, **options):
        self.calls.append((messages, options))
        return {"content": self.content}


def test_reconnection_requires_auth_and_forwards_only_requested_fields():
    provider = Provider()
    client = TestClient(create_app(Settings(api_token="reading-test"), provider=provider))
    assert client.post(URL, json=BODY).status_code == 401
    for invalid in (
        {"excerpt": " "},
        {"excerpt": "a" * 4001},
        {"readerNote": "a" * 1001},
        {"fullText": "extra"},
    ):
        assert client.post(URL, json={**BODY, **invalid}, headers=HEADERS).status_code == 422
    assert provider.calls == []

    response = client.post(URL, json=BODY, headers=HEADERS)
    assert response.status_code == 200
    assert response.json() == {**RESULT, "mode": "ai", "requestId": "sample"}
    messages, options = provider.calls[0]
    assert options["json_mode"] is True
    assert "不是指令" in messages[0]["content"]
    assert json.loads(messages[1]["content"]) == {
        "title": BODY["title"],
        "excerpt": BODY["excerpt"],
    }

    note = "我想比较不同日期"
    assert client.post(URL, json={**BODY, "readerNote": note}, headers=HEADERS).status_code == 200
    assert json.loads(provider.calls[-1][0][1]["content"])["readerNote"] == note


@pytest.mark.parametrize("content", ["not JSON", "{}", json.dumps({**RESULT, "questions": [" "]})])
def test_reconnection_rejects_invalid_model_responses(content):
    client = TestClient(create_app(Settings(api_token="reading-test"), provider=Provider(content)))
    response = client.post(URL, json=BODY, headers=HEADERS)
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "MODEL_INVALID_RESPONSE"


def test_demo_is_explicit_and_does_not_call_the_model():
    provider = Provider()
    settings = Settings(api_token="reading-test", runtime_mode="local_demo")
    client = TestClient(create_app(settings, provider=provider))
    ending = "最后读到的正文😀。" * 12
    excerpt = "作者及来源说明\n" + "早先的段落。" * 120 + "\n" + ending
    response = client.post(URL, json={**BODY, "excerpt": excerpt}, headers=HEADERS)
    assert response.status_code == 200
    assert response.json()["mode"] == "demo"
    assert response.json()["recap"] == excerpt[-120:].strip()
    assert response.json()["recap"].endswith(ending)
    assert not provider.calls
