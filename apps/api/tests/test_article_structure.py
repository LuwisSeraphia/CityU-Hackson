import json

import pytest
from fastapi.testclient import TestClient

from app.api.article_structure import article_chunks
from app.api.server import create_app
from app.infrastructure.config import Settings

URL = "/api/knowledge/article-structure"
HEADERS = {"Authorization": "Bearer structure-test"}
BODY = {
    "documentId": "test-document",
    "version": "version-1",
    "title": "社区雨水花园",
    "paragraphs": ["社区容易积水。", "雨水花园用于蓄水。", "维护重点是清理沉积物。"],
}


class Provider:
    def __init__(self, starts=(0, 1, 2)):
        self.starts = starts
        self.calls = []

    async def chat(self, messages, **options):
        data = json.loads(messages[-1]["content"])
        self.calls.append(data)
        if "paragraphCount" not in data:
            return {"content": json.dumps({"summary": "完整的分块摘要"})}
        draft = {
            "theme": "社区管理雨水的办法",
            "sections": [
                {
                    "start": index,
                    "title": f"部分 {index}",
                    "summary": "正文概要",
                    "ideas": ["核心观点"],
                    "concepts": ["概念"],
                }
                for index in self.starts
            ],
        }
        return {"content": json.dumps(draft)}


def client_for(provider, mode="cloud"):
    settings = Settings(api_token="structure-test", runtime_mode=mode)
    return TestClient(create_app(settings, provider=provider))


def test_structure_is_authenticated_cached_and_covers_all_paragraphs():
    provider = Provider((0, 2, 3))
    client = client_for(provider)
    body = {**BODY, "paragraphs": [*BODY["paragraphs"], "追加介绍监测方案。"]}
    assert client.post(URL, json=body).status_code == 401
    result = client.post(URL, json=body, headers=HEADERS).json()
    assert [(s["id"], s["start"], s["end"]) for s in result["sections"]] == [
        ("section-1-2", 0, 1),
        ("section-3-3", 2, 2),
        ("section-4-4", 3, 3),
    ]
    assert [text for _, text in provider.calls[0]["paragraphs"]] == body["paragraphs"]
    assert client.post(URL, json=body, headers=HEADERS).json() == result
    assert len(provider.calls) == 1
    changed = {**body, "paragraphs": [*BODY["paragraphs"], "改变末段"]}
    assert client.post(URL, json=changed, headers=HEADERS).status_code == 200
    assert len(provider.calls) == 2


def test_long_articles_are_chunked_without_omitting_any_paragraph_text():
    paragraphs = ["甲" * 9500, "乙" * 20000, "丙" * 4000]
    chunks = list(article_chunks(paragraphs))
    assert len(chunks) > 1
    for index, text in enumerate(paragraphs):
        assert "".join(part for chunk in chunks for i, part in chunk if i == index) == text
    provider = Provider()
    client = client_for(provider)
    result = client.post(URL, json={**BODY, "paragraphs": paragraphs}, headers=HEADERS)
    assert result.status_code == 200
    assert len(provider.calls) == len(chunks) + 1
    merged = provider.calls[-1]["chunkSummaries"]
    assert [(s["start"], s["end"]) for s in merged] == [(c[0][0], c[-1][0]) for c in chunks]


@pytest.mark.parametrize("starts", [(1, 2, 3), (0, 2, 1), (0, 1, 1), (0, 1, 3)])
def test_invalid_section_ranges_are_rejected(starts):
    provider = Provider(starts)
    response = client_for(provider).post(URL, json=BODY, headers=HEADERS)
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "MODEL_INVALID_RESPONSE"
    assert len(provider.calls) == 2


def test_structure_retries_bad_ranges_and_accepts_fenced_json_without_concepts():
    class RepairingProvider(Provider):
        async def chat(self, messages, **options):
            result = await super().chat(messages, **options)
            draft = json.loads(result["content"])
            if len(self.calls) == 1:
                draft["sections"][2]["start"] = 99
                return {"content": json.dumps(draft)}
            assert "上一次结果未通过" in messages[0]["content"]
            for section in draft["sections"]:
                section.pop("concepts")
            return {"content": "```json\n" + json.dumps(draft) + "\n```"}

    provider = RepairingProvider()
    client = client_for(provider)
    response = client.post(URL, json=BODY, headers=HEADERS)
    assert response.status_code == 200
    result = response.json()
    assert [section["start"] for section in result["sections"]] == [0, 1, 2]
    assert all(section["concepts"] == [] for section in result["sections"])
    assert client.post(URL, json=BODY, headers=HEADERS).json() == result
    assert len(provider.calls) == 2


def test_insufficient_paragraphs_and_demo_mode_do_not_invent_sections():
    provider = Provider()
    result = client_for(provider).post(URL, json={**BODY, "paragraphs": ["短文"]}, headers=HEADERS)
    assert result.status_code == 422
    assert result.json()["error"]["code"] == "ARTICLE_TOO_FEW_PARAGRAPHS"
    result = client_for(provider, "local_demo").post(URL, json=BODY, headers=HEADERS)
    assert result.status_code == 503
    assert provider.calls == []
