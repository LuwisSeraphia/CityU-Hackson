"""Project bookshelf metadata into a graph and suggest reusable tags."""

import re
from collections import defaultdict
from typing import Annotated
from unicodedata import normalize

from pydantic import Field, StringConstraints, field_validator

from app.validation import Strict

Tag = Annotated[str, StringConstraints(strip_whitespace=True, max_length=24)]
TagKey = Annotated[str, StringConstraints(strip_whitespace=True, max_length=96)]


def tag_key(value: str) -> str:
    return normalize("NFKC", value).strip().lower()


def tag_labels(tags: list[str]) -> dict[str, str]:
    labels = {}
    for label in tags:
        key = tag_key(label)
        if key and key != "示例":
            labels.setdefault(key, label.strip())
    return labels


class GraphDocument(Strict):
    id: str = Field(min_length=1, max_length=128)
    title: str = Field(max_length=120)
    category: str = Field(max_length=120)
    tags: list[Tag] = Field(default_factory=list, max_length=8)


class GraphInput(Strict):
    documents: list[GraphDocument] = Field(max_length=24)
    shared_tags: list[TagKey] = Field(default_factory=list, max_length=192)

    @field_validator("documents")
    @classmethod
    def unique_documents(cls, documents):
        if len({doc.id for doc in documents}) != len(documents):
            raise ValueError("知识编号重复")
        return documents


class TagSuggestionInput(Strict):
    title: str = Field(default="", max_length=120)
    text: str = Field(default="", max_length=6000)
    vocabulary: list[Tag] = Field(max_length=160)
    existing_tags: list[Tag] = Field(default_factory=list, max_length=8)


def build_graph(body: GraphInput) -> dict:
    nodes, edges = {}, []
    tagged = defaultdict(list)
    labels = {}
    for doc in body.documents:
        category = doc.category.strip() or "待整理"
        category_id, doc_id = f"category:{category}", f"document:{doc.id}"
        nodes[category_id] = {
            "id": category_id,
            "type": "category",
            "label": category,
            "category": category,
        }
        nodes[doc_id] = {
            "id": doc_id,
            "type": "document",
            "label": doc.title,
            "category": category,
            "documentId": doc.id,
        }
        edges.append({"from": category_id, "to": doc_id, "type": "category"})
        for key, label in tag_labels(doc.tags).items():
            labels.setdefault(key, label)
            tagged[key].append(doc_id)

    shared = {tag_key(tag) for tag in body.shared_tags}
    candidates = [
        (key, sources) for key, sources in tagged.items() if len(sources) > 1 or key in shared
    ]
    candidates.sort(key=lambda entry: -len(entry[1]))
    for key, sources in candidates[:12]:
        tag_id = f"tag:{key}"
        nodes[tag_id] = {"id": tag_id, "type": "tag", "label": labels[key]}
        edges.extend({"from": tag_id, "to": source, "type": "tag"} for source in sources)
    return {"nodes": list(nodes.values()), "edges": edges}


def suggest_tags(body: TagSuggestionInput) -> dict:
    title, content = tag_key(body.title), tag_key(body.text)
    existing = tag_labels(body.existing_tags)
    matches = []
    for key, label in tag_labels(body.vocabulary).items():
        if key in existing:
            continue
        pattern = re.escape(key)
        if key.isascii():
            pattern = rf"(?<![a-z0-9_]){pattern}(?![a-z0-9_])"
        if re.search(pattern, title):
            matches.append((0, label, "标题"))
        elif re.search(pattern, content):
            matches.append((1, label, "正文"))
    matches.sort(key=lambda result: result[0])
    return {
        "suggestions": [
            {"label": label, "matched_in": matched_in}
            for _, label, matched_in in matches[: max(0, 8 - len(body.existing_tags))]
        ]
    }
