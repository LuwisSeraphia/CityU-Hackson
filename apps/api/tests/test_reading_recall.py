import json

import pytest
from fastapi.testclient import TestClient

from app.api.reading_recall import MAX_READ_CHARS, read_passages
from app.api.server import create_app
from app.infrastructure.config import Settings

STRUCTURE_URL = "/api/knowledge/article-structure"
RECALL_URL = "/api/knowledge/reading-recall"
HEADERS = {"Authorization": "Bearer recall-test"}
READ = "The rain garden holds runoff in a gravel layer, then releases it slowly into the soil."
PARTIAL = "The team also records the water level every hour. "
UNREAD = "The team later finds a broken valve."
BODY = {
    "documentId": "rain-trial",
    "version": "v1",
    "title": "Garden trial",
    "paragraphs": [
        "The street floods each spring.",
        READ,
        PARTIAL + UNREAD,
        "The final report mentions pollen.",
    ],
}


def questions(quote="holds runoff in a gravel layer", paragraph=1):
    return [
        {
            "question": f"Question {index}",
            "options": ["First option", "Second option", "Third option", "Fourth option"],
            "correctIndex": index,
            "explanation": "The gravel stores water before it seeps into the soil.",
            "evidence": [{"paragraph": paragraph, "quote": quote}],
        }
        for index in range(3)
    ]


class Provider:
    def __init__(self, output=None):
        self.output = questions() if output is None else output
        self.quiz_inputs = []

    async def chat(self, messages, **options):
        data = json.loads(messages[-1]["content"])
        if "paragraphCount" in data:
            return {
                "content": json.dumps(
                    {
                        "theme": "Rainwater",
                        "sections": [
                            {
                                "start": i,
                                "title": f"Part {i}",
                                "summary": "Explanation",
                                "ideas": ["Idea"],
                                "concepts": [],
                            }
                            for i in (0, 1, 3)
                        ],
                    }
                )
            }
        self.quiz_inputs.append(data)
        return {"content": json.dumps({"questions": self.output})}


def prepare(provider):
    client = TestClient(create_app(Settings(api_token="recall-test"), provider=provider))
    structure = client.post(STRUCTURE_URL, json=BODY, headers=HEADERS).json()
    return client, {
        "documentId": BODY["documentId"],
        "version": BODY["version"],
        "analysisId": structure["analysisId"],
        "sectionId": structure["sections"][1]["id"],
        "interruptionParagraph": 2,
        "readCharacters": len(PARTIAL),
    }


def test_quiz_has_three_questions_and_only_uses_the_read_slice():
    provider = Provider()
    client, params = prepare(provider)
    assert client.post(RECALL_URL, json=params).status_code == 401
    response = client.post(RECALL_URL, json=params, headers=HEADERS)
    assert response.status_code == 200
    assert len(response.json()["questions"]) == 3
    assert provider.quiz_inputs == [
        {"paragraphs": [[0, BODY["paragraphs"][0]], [1, READ], [2, PARTIAL]]}
    ]
    response = client.post(
        RECALL_URL, json={**params, "readerNote": "Water level?"}, headers=HEADERS
    )
    assert response.status_code == 200
    assert provider.quiz_inputs[-1]["readerNote"] == "Water level?"


@pytest.mark.parametrize(
    "change,status",
    [
        ({"sectionId": "section-1-1"}, 422),
        ({"version": "edited"}, 409),
        ({"readCharacters": 1000}, 422),
        ({"sectionId": "section-1-1", "interruptionParagraph": 0, "readCharacters": 0}, 422),
    ],
)
def test_invalid_or_insufficient_read_ranges_do_not_reach_model(change, status):
    provider = Provider()
    client, params = prepare(provider)
    response = client.post(RECALL_URL, json={**params, **change}, headers=HEADERS)
    assert response.status_code == status
    assert provider.quiz_inputs == []


@pytest.mark.parametrize(
    "output",
    [
        questions(UNREAD, 2),
        questions("made-up original text"),
        questions("The final report", 3),
        questions()[:2],
        [{**questions()[0], "correctIndex": 4}, *questions()[1:]],
        [{**questions()[0], "options": ["Same", "same", "Another", "Last"]}, *questions()[1:]],
    ],
)
def test_rejects_ungrounded_or_invalid_questions(output):
    client, params = prepare(Provider(output))
    response = client.post(RECALL_URL, json=params, headers=HEADERS)
    assert response.status_code == 502


def test_model_can_decline_when_the_text_does_not_support_three_questions():
    client, params = prepare(Provider([]))
    response = client.post(RECALL_URL, json=params, headers=HEADERS)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "READING_RECALL_INSUFFICIENT"


def test_opening_of_second_section_can_use_earlier_section_without_a_length_gate():
    early = BODY["paragraphs"][0]
    draft = questions(early, 0)
    draft[0]["evidence"] = [{"paragraph": 1, "quote": READ[:8]}]
    draft[1]["evidence"] = [{"paragraph": 0, "quote": "each spring"}]
    draft[2]["evidence"] = [{"paragraph": 0, "quote": "The street"}]
    provider = Provider(draft)
    client, params = prepare(provider)
    response = client.post(
        RECALL_URL,
        json={**params, "interruptionParagraph": 1, "readCharacters": 8},
        headers=HEADERS,
    )
    assert response.status_code == 200
    assert provider.quiz_inputs == [{"paragraphs": [[0, early], [1, READ[:8]]]}]
    assert [q["question"] for q in response.json()["questions"]] == [
        "Question 2",
        "Question 1",
        "Question 0",
    ]


def test_long_read_keeps_ordered_excerpts_from_early_middle_and_late_positions():
    text = "a" * 3000 + "b" * 5000 + "c" * 7000
    passages = list(read_passages([text, "last read words. unread tail"], 1, 16))
    assert sum(len(fragment) for _, _, fragment in passages) == MAX_READ_CHARS
    assert passages[0][2].startswith("a")
    assert passages[1][2].startswith("b")
    assert passages[-1] == (1, 0, "last read words.")
    assert [offset for index, offset, _ in passages if index == 0] == sorted(
        offset for index, offset, _ in passages if index == 0
    )


@pytest.mark.parametrize("kind", ["pdf", "pptx", "docx"])
def test_document_quiz_verifies_checkpoint_and_preserves_evidence_block_ids(kind):
    provider = Provider()
    client = TestClient(create_app(Settings(api_token="recall-test"), provider=provider))
    locations = [
        {"id": f"block-{index}", **({"unit": unit} if kind != "docx" else {})}
        for index, unit in enumerate([1, 2, 2, 3])
    ]
    if kind == "docx":
        locations[1]["headingLevel"] = 2
    structure = client.post(
        STRUCTURE_URL,
        json={**BODY, "documentType": kind, "locations": locations},
        headers=HEADERS,
    )
    assert structure.status_code == 200
    structure = structure.json()
    args = {
        "documentId": BODY["documentId"],
        "version": BODY["version"],
        "analysisId": structure["analysisId"],
        "sectionId": structure["sections"][1]["id"],
        "interruptionParagraph": 2,
        "interruptionBlockId": "block-2",
        "readCharacters": len(PARTIAL),
    }
    assert (
        client.post(
            RECALL_URL, json={**args, "interruptionBlockId": "block-3"}, headers=HEADERS
        ).status_code
        == 422
    )
    response = client.post(RECALL_URL, json=args, headers=HEADERS)
    assert response.status_code == 200
    assert all(q["evidence"][0]["blockId"] == "block-1" for q in response.json()["questions"])
    assert UNREAD not in str(provider.quiz_inputs)
    if kind != "docx":
        calls = len(provider.quiz_inputs)
        result = client.post(RECALL_URL, json={**args, "readBeforeParagraph": 2}, headers=HEADERS)
        assert result.status_code == 422
        assert len(provider.quiz_inputs) == calls
        result = client.post(RECALL_URL, json={**args, "readBeforeParagraph": 1}, headers=HEADERS)
        assert result.status_code == 502  # The fixture deliberately cites an unread block.
        assert provider.quiz_inputs[-1]["paragraphs"] == [[0, BODY["paragraphs"][0]]]


def test_presentation_sections_cannot_start_in_the_middle_of_a_slide():
    client = TestClient(create_app(Settings(api_token="recall-test"), provider=Provider()))
    locations = [{"id": str(index), "unit": unit} for index, unit in enumerate([1, 1, 2, 3])]
    response = client.post(
        STRUCTURE_URL,
        json={**BODY, "documentType": "pptx", "locations": locations},
        headers=HEADERS,
    )
    assert response.status_code == 502
