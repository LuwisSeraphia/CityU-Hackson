from app.application.contracts.context import ResponseOptions as ResponseOptions
from typing import Literal

from pydantic import Field, field_validator

from app.validation import Strict as Strict, validate_text as validate_text
from app.domain.memory.legacy_schemas import Candidate as Candidate, Extraction as Extraction


class FocusPassage(Strict):
    offset: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=6500)
    quote: str = Field(min_length=1, max_length=2000)
    quote_offset: int = Field(ge=0)
    label: str = Field(min_length=1, max_length=240)
    summary: str = Field(default="", max_length=500)


class ReadingFocus(Strict):
    origin: Literal["browser"]
    document_id: str = Field(min_length=1, max_length=128)
    version: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=512)
    intent: Literal["explain", "resume", "overview", "lookup"]
    reader_note: str = Field(default="", max_length=1000)
    passages: list[FocusPassage] = Field(min_length=1, max_length=5)


class ChatInput(Strict):
    graph_context: str = Field(default="", max_length=4000)
    reading_focus: ReadingFocus | None = None
    world_id: str | None = Field(default=None, min_length=1, max_length=64)
    response_options: ResponseOptions | None = None
    recall_reading: bool = False
    knowledge_collection_ids: list[str] = Field(default_factory=list, max_length=32)
    conversation_id: str
    text: str = Field(min_length=1, max_length=16000)
    request_id: str = Field(min_length=1, max_length=128)
    file_ids: list[str] = Field(default_factory=list, max_length=10)
    retry_message_id: str | None = None
    memory_policy_override: Literal["default", "skip"] = "default"

    @field_validator("text")
    @classmethod
    def safe(cls, value):
        return validate_text(value)


class RecordInput(Strict):
    conversation_id: str
    text: str = Field(min_length=1, max_length=16000)
    client_timezone: str = "Asia/Shanghai"


class Revision(Strict):
    base_version_id: str | None = None
    text: str = Field(min_length=1, max_length=4000)
