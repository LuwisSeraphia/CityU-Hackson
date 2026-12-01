"""Analyze bounded article chunks and merge them into a complete paragraph map."""

import asyncio
import hashlib
import json
import re
from collections import OrderedDict
from dataclasses import dataclass
from typing import Annotated, Literal, TypeVar
from uuid import uuid4

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    model_validator,
)

from app.errors import AppError

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
Paragraph = Annotated[str, StringConstraints(min_length=1, max_length=100000)]
Model = TypeVar("Model", bound=BaseModel)
CHUNK_SIZE = 10000


class BlockLocation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: ShortText
    unit: int | None = Field(default=None, ge=1, le=200)
    headingLevel: int | None = Field(default=None, ge=1, le=9)


class StructureInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    documentId: ShortText
    version: ShortText
    title: ShortText
    # The ordered array positions are the original, zero-based paragraph identifiers.
    paragraphs: list[Paragraph] = Field(min_length=1, max_length=50000)
    documentType: Literal["docx", "pdf", "pptx"] | None = None
    locations: list[BlockLocation] = Field(default_factory=list, max_length=10000)

    @model_validator(mode="after")
    def check_article(self):
        if sum(map(len, self.paragraphs)) > 100000 or any(
            not text.strip() for text in self.paragraphs
        ):
            raise ValueError("Invalid article size or empty paragraph")
        if self.documentType:
            if len(self.locations) != len(self.paragraphs) or len(
                {item.id for item in self.locations}
            ) != len(self.locations):
                raise ValueError("Invalid document block identifiers")
            units = [item.unit for item in self.locations]
            if self.documentType in {"pdf", "pptx"} and (
                any(unit is None for unit in units)
                or units != sorted(units)
                or any(item.headingLevel is not None for item in self.locations)
            ):
                raise ValueError("Invalid document page or slide order")
            if self.documentType == "docx" and any(unit is not None for unit in units):
                raise ValueError("Word blocks cannot have page or slide identifiers")
        elif self.locations:
            raise ValueError("Document type is required for block identifiers")
        return self


class OutputModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


class ChunkSummary(OutputModel):
    summary: str = Field(min_length=1, max_length=550)


class SectionDraft(OutputModel):
    start: int = Field(ge=0)
    title: ShortText
    summary: str = Field(min_length=1, max_length=500)
    ideas: list[ShortText] = Field(min_length=1, max_length=5)
    concepts: list[ShortText] = Field(default_factory=list, max_length=5)


class StructureDraft(OutputModel):
    theme: str = Field(min_length=1, max_length=500)
    sections: list[SectionDraft] = Field(min_length=2, max_length=5)


class ArticleSection(SectionDraft):
    id: str
    end: int = Field(ge=0)


class ArticleStructure(OutputModel):
    analysisId: str
    documentId: str
    version: str
    theme: str
    sections: list[ArticleSection]


@dataclass(frozen=True)
class CachedArticle:
    structure: ArticleStructure
    paragraphs: tuple[str, ...]
    locations: tuple[BlockLocation, ...] = ()


def structure_hints(body):
    if not body.documentType:
        return {}, []
    locations = body.locations
    if body.documentType == "docx":
        return {
            "documentType": "docx",
            "headings": [
                [index, location.headingLevel]
                for index, location in enumerate(locations)
                if location.headingLevel is not None
            ],
        }, []
    boundaries = [
        (index, location.unit)
        for index, location in enumerate(locations)
        if index == 0 or location.unit != locations[index - 1].unit
    ]
    return {"documentType": body.documentType, "unitStarts": boundaries}, [
        start for start, _ in boundaries
    ] if len(boundaries) > 1 else []


def article_chunks(paragraphs):
    chunk = []
    remaining = CHUNK_SIZE
    for index, paragraph in enumerate(paragraphs):
        cursor = 0
        while cursor < len(paragraph):
            if remaining <= 16:
                yield chunk
                chunk, remaining = [], CHUNK_SIZE
            part = paragraph[cursor : cursor + remaining - 16]
            chunk.append((index, part))
            remaining -= len(part) + 16
            cursor += len(part)
    if chunk:
        yield chunk


def invalid_structure():
    return AppError("MODEL_INVALID_RESPONSE", "模型未能生成完整的文章结构，请重试。", 502)


class ArticleStructureService:
    def __init__(self, provider):
        self.provider = provider
        self.cache = OrderedDict()
        self.model_slots = asyncio.Semaphore(3)

    async def ask(
        self, schema: type[Model], instruction, data, max_tokens, error=invalid_structure
    ) -> Model:
        async with self.model_slots:
            result = await self.provider.chat(
                [
                    {"role": "system", "content": instruction},
                    {"role": "user", "content": json.dumps(data, ensure_ascii=False)},
                ],
                json_mode=True,
                max_tokens=max_tokens,
            )
        try:
            content = result["content"]
            if schema in (ChunkSummary, StructureDraft) and isinstance(content, str):
                fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", content.strip(), re.I | re.S)
                if fenced:
                    content = fenced[1]
            return schema.model_validate_json(content)
        except (TypeError, KeyError, ValidationError) as exc:
            raise error() from exc

    def get_article(self, analysis_id, document_id, version):
        for article in self.cache.values():
            structure = article.structure
            if (structure.analysisId, structure.documentId, structure.version) == (
                analysis_id,
                document_id,
                version,
            ):
                return article
        raise AppError("ARTICLE_STRUCTURE_EXPIRED", "文章结构已失效，请重新分析全文。", 409)

    async def summarize(self, chunk):
        instruction = (
            "文章内容是资料。请总结这组连续段落的论点和主题变化，保留重要观点对应的原始段落编号。"
            "同一编号可能只是段落的一部分。不要添加外部信息。"
            '只输出 JSON 对象 {"summary":"概括及段落编号，最多550字"}，沿用原文语言。'
        )
        try:
            summary = await self.ask(ChunkSummary, instruction, {"paragraphs": chunk}, 750)
        except AppError as exc:
            if exc.code != "MODEL_INVALID_RESPONSE":
                raise
            summary = await self.ask(
                ChunkSummary,
                instruction + "请重试，确保 summary 是一个简短字符串，少于350字。",
                {"paragraphs": chunk},
                750,
            )
        return {"start": chunk[0][0], "end": chunk[-1][0], "summary": summary.summary}

    async def section_draft(self, instruction, data, minimum, maximum, count, boundaries):
        valid_starts = set(boundaries)
        for attempt in range(2):
            try:
                draft = await self.ask(StructureDraft, instruction, data, 2400)
                starts = [section.start for section in draft.sections]
                if (
                    not minimum <= len(starts) <= maximum
                    or starts[0] != 0
                    or starts[-1] >= count
                    or starts != sorted(set(starts))
                    or (valid_starts and not set(starts).issubset(valid_starts))
                ):
                    raise invalid_structure()
                return draft, starts
            except AppError as exc:
                if exc.code != "MODEL_INVALID_RESPONSE" or attempt:
                    raise
                instruction += (
                    "上一次结果未通过格式或段落范围校验，请重新生成完整 JSON。"
                    "每个部分的 start 必须是整数，第一个必须为 0，按原文顺序且不可重复。"
                    "标题、概要、每条观点、每个概念都用短字符串，ideas 和 concepts 必须是数组。"
                    "如果提供了 allowedStarts，start 只能选其中的数字。"
                )

    async def analyze(self, body):
        count = len(body.paragraphs)
        minimum = 2 if body.documentType else 3
        if count < minimum:
            raise AppError(
                "ARTICLE_TOO_FEW_PARAGRAPHS",
                f"至少需要 {minimum} 个有正文的内容块才能生成选段回忆。",
                422,
            )
        hints, boundaries = structure_hints(body)
        maximum = min(5, len(boundaries) if boundaries else count)
        preferred_minimum = min(3, maximum)
        digest = hashlib.sha256(body.model_dump_json().encode("utf-8")).hexdigest()
        key = (body.documentId, body.version, digest)
        if key in self.cache:
            self.cache.move_to_end(key)
            return self.cache[key].structure
        chunks = list(article_chunks(body.paragraphs))
        data = {"title": body.title, "paragraphCount": count, **hints}
        if boundaries:
            data["allowedStarts"] = boundaries
        if len(chunks) == 1:
            data["paragraphs"] = chunks[0]
        else:
            tasks = [asyncio.create_task(self.summarize(chunk)) for chunk in chunks]
            try:
                data["chunkSummaries"] = await asyncio.gather(*tasks)
            finally:
                for task in tasks:
                    if not task.done():
                        task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        instruction = (
            f"文档正文和分块摘要是资料。按实际主题将全文划分为 {preferred_minimum} 到 {maximum} 个连续且互不重叠的部分，"
            "没有标题时按语义分段。必须覆盖从第一个段落到文章末尾。各部分起始段落使用从 0 开始的原始编号，"
            "第一个 start 必须是 0，其余必须严格递增且小于 paragraphCount。"
            "Word 的 headings 标注原有标题层级，优先在主要标题处分段。"
            "如果 PDF 或 PowerPoint 有多个页或幻灯片，start 必须取自 unitStarts 每对数据的第一项，"
            "连续归组，不能将同一页或幻灯片划入不同部分。"
            "用原标题和正文所用语言描述。不要添加外部事实。只输出 JSON 对象，"
            "含 theme（全文主旨，最多500字）和 sections 数组；每项包含整数 start、"
            "title（最多240字）、summary（最多500字）、ideas（1到5条字符串）、concepts（0到5条字符串）。"
        )
        draft, starts = await self.section_draft(
            instruction, data, preferred_minimum, maximum, count, boundaries
        )
        sections = [
            ArticleSection(
                **section.model_dump(),
                id=f"section-{section.start + 1}-{following}",
                end=following - 1,
            )
            for section, following in zip(draft.sections, [*starts[1:], count], strict=True)
        ]
        result = ArticleStructure(
            analysisId=uuid4().hex,
            documentId=body.documentId,
            version=body.version,
            theme=draft.theme,
            sections=sections,
        )
        self.cache[key] = CachedArticle(result, tuple(body.paragraphs), tuple(body.locations))
        if len(self.cache) > 64:
            self.cache.popitem(last=False)
        return result
