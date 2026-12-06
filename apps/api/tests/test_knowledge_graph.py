from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.server import create_app
from app.infrastructure.config import Settings

HEADERS = {"Authorization": "Bearer test-graph-token"}


def test_graph_projects_real_membership_and_shared_tags():
    client = TestClient(create_app(Settings(api_token=SecretStr("test-graph-token"))))
    documents = [
        {"id": "one", "title": "植物观察", "category": "自然知识", "tags": ["ＡI", "示例", "ai"]},
        {"id": "two", "title": "技术观察", "category": "技术与创造", "tags": ["ai", "示例"]},
    ]
    request = {"documents": documents}
    assert client.post("/api/knowledge/graph", json=request).status_code == 401
    response = client.post("/api/knowledge/graph", json=request, headers=HEADERS)
    assert response.status_code == 200
    graph = response.json()
    assert [node["id"] for node in graph["nodes"] if node["type"] == "tag"] == ["tag:ai"]
    assert graph["edges"] == [
        {"from": "category:自然知识", "to": "document:one", "type": "category"},
        {"from": "category:技术与创造", "to": "document:two", "type": "category"},
        {"from": "tag:ai", "to": "document:one", "type": "tag"},
        {"from": "tag:ai", "to": "document:two", "type": "tag"},
    ]
    response = client.post(
        "/api/knowledge/graph",
        json={"documents": documents[:1], "shared_tags": ["ai"]},
        headers=HEADERS,
    )
    assert response.json()["edges"][-1]["from"] == "tag:ai"
    response = client.post(
        "/api/knowledge/graph", json={"documents": [documents[0]] * 2}, headers=HEADERS
    )
    assert response.status_code == 422


def test_tags_suggest_only_reusable_matches_with_provenance():
    client = TestClient(create_app(Settings(api_token=SecretStr("test-graph-token"))))
    response = client.post(
        "/api/knowledge/suggest-tags",
        headers=HEADERS,
        json={
            "title": "ＡＩ 与植物观察",
            "text": "关键词：光合作用、detail",
            "vocabulary": ["观察", "示例", "AI", "光合作用", "植物", "tail"],
            "existing_tags": [" 观察 "],
        },
    )
    assert response.status_code == 200
    assert response.json() == {
        "suggestions": [
            {"label": "AI", "matched_in": "标题"},
            {"label": "植物", "matched_in": "标题"},
            {"label": "光合作用", "matched_in": "正文"},
        ]
    }
