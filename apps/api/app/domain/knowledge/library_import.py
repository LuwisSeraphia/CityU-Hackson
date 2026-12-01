"""Extract ordered reading blocks from uploaded documents without saving uploads."""

import hashlib
import io
import posixpath
import re
import zipfile
from pathlib import PurePath

from docx import Document
from docx.table import Table
from lxml import etree
from pypdf import PdfReader

from app.errors import AppError

MIMES = {
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pdf": "application/pdf",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}
PPT = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def check_archive(data, member):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 2000 or sum(entry.file_size for entry in entries) > 50_000_000:
            raise AppError("FILE_TOO_COMPLEX", "文档展开后过大。", 422)
        if member not in archive.namelist() or "[Content_Types].xml" not in archive.namelist():
            raise ValueError("wrong Office container")


def word_blocks(data, add):
    check_archive(data, "word/document.xml")
    doc = Document(io.BytesIO(data))
    for index, item in enumerate(doc.iter_inner_content(), 1):
        if isinstance(item, Table):
            rows = [[cell.text for cell in row.cells] for row in item.rows]
            if any(cell.strip() for row in rows for cell in row):
                add(f"word-{index}", "table", "\n".join(" | ".join(row) for row in rows), rows=rows)
            continue
        style = item.style
        heading = re.fullmatch(r"Heading ?([1-9])", style.style_id if style else "", re.I)
        if heading:
            add(f"word-{index}", "heading", item.text, level=int(heading[1]))
        else:
            add(f"word-{index}", "paragraph", item.text)
    return doc.core_properties.title, doc.core_properties.author


def pdf_blocks(data, add):
    if not data.startswith(b"%PDF-"):
        raise ValueError("missing PDF signature")
    pdf = PdfReader(io.BytesIO(data))
    if pdf.is_encrypted or len(pdf.pages) > 200:
        raise AppError("PDF_UNSUPPORTED", "请上传未加密且不超过 200 页的 PDF。", 422)
    for number, page in enumerate(pdf.pages, 1):
        add(f"page-{number}", "page", "", page=number)
        for index, block in enumerate(re.split(r"\n[ \t]*\n", page.extract_text() or ""), 1):
            add(f"page-{number}-{index}", "paragraph", block, page=number)
    metadata = pdf.metadata
    return (metadata.title, metadata.author) if metadata else ("", "")


def xml_part(archive, name):
    root = etree.fromstring(
        archive.read(name), parser=etree.XMLParser(resolve_entities=False, no_network=True)
    )
    if root.getroottree().docinfo.doctype:
        raise ValueError("unsupported XML declaration")
    return root


def slide_blocks(data, add):
    check_archive(data, "ppt/presentation.xml")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        presentation = xml_part(archive, "ppt/presentation.xml")
        relationships = xml_part(archive, "ppt/_rels/presentation.xml.rels")
        targets = {
            rel.get("Id"): rel.get("Target")
            for rel in relationships
            if rel.get("TargetMode") != "External"
        }
        slides = presentation.findall("p:sldIdLst/p:sldId", PPT)
        if len(slides) > 200:
            raise AppError("FILE_TOO_COMPLEX", "PPTX 超过 200 张幻灯片。", 422)
        for number, slide in enumerate(slides, 1):
            target = targets[slide.get(f"{{{PPT['r']}}}id")]
            part = posixpath.normpath(
                target.lstrip("/") if target.startswith("/") else f"ppt/{target}"
            )
            if not re.fullmatch(r"ppt/slides/[^/]+\.xml", part):
                raise ValueError("invalid slide reference")
            root = xml_part(archive, part)
            slide_id = f"slide-{slide.get('id', number)}"
            title = ""
            for shape in root.findall(".//p:sp", PPT):
                placeholder = shape.find("p:nvSpPr/p:nvPr/p:ph", PPT)
                if placeholder is not None and placeholder.get("type") in {"title", "ctrTitle"}:
                    title = " ".join(run.text or "" for run in shape.findall(".//a:t", PPT)).strip()
                    if title:
                        break
            add(slide_id, "slide", title, slide=number)
            for index, paragraph in enumerate(root.findall(".//a:p", PPT), 1):
                props = paragraph.find("a:pPr", PPT)
                text = "".join(run.text or "" for run in paragraph.findall(".//a:t", PPT)).strip()
                level = int(props.get("lvl", 0)) if props is not None else 0
                bullet = props is not None and (
                    props.find("a:buChar", PPT) is not None
                    or props.find("a:buAutoNum", PPT) is not None
                    or props.get("lvl") is not None
                )
                if text and text != title:
                    add(
                        f"{slide_id}-{index}",
                        "bullet" if bullet else "paragraph",
                        text,
                        slide=number,
                        level=level,
                    )
        if "docProps/core.xml" in archive.namelist():
            metadata = xml_part(archive, "docProps/core.xml")
            dc = "{http://purl.org/dc/elements/1.1/}"
            return metadata.findtext(dc + "title"), metadata.findtext(dc + "creator")
    return "", ""


def parse_library_upload(filename, mime, data, limit):
    name = filename.replace("\\", "/").split("/")[-1]
    ext = PurePath(name).suffix.lower().lstrip(".")
    if ext not in MIMES or mime not in (None, "", MIMES[ext], "application/octet-stream"):
        raise AppError("FILE_TYPE_UNSUPPORTED", "请选择 DOCX、PDF 或 PPTX 文件。", 415)
    if len(data) > limit:
        raise AppError("FILE_TOO_LARGE", "文件超过上传大小限制。", 413)
    blocks = []

    def add(identifier, kind, text, **metadata):
        text = text.replace("\x00", "").strip()
        if text or kind in {"page", "slide"}:
            blocks.append({"id": identifier, "type": kind, "text": text, **metadata})

    try:
        title, author = {"docx": word_blocks, "pdf": pdf_blocks, "pptx": slide_blocks}[ext](
            data, add
        )
    except AppError:
        raise
    except Exception as exc:
        raise AppError(
            "FILE_PARSE_FAILED", "无法解析文件，请检查扩展名与文档内容是否匹配。", 422
        ) from exc
    text = "\n\n".join(block["text"] for block in blocks if block["text"])
    warnings = []
    if not text.strip():
        if ext != "pdf" or not blocks:
            raise AppError("FILE_NO_TEXT", "文档没有可提取的文本。", 422)
        warnings.append("PDF 可按原版阅读。搜索正文和生成回忆题需要可提取的文字或 OCR。")
    if len(text.encode("utf-16-le", errors="replace")) // 2 > 100000 or len(blocks) > 10000:
        raise AppError("FILE_TOO_LARGE", "提取的正文超过知识库限制，请拆分文档。", 413)
    return {
        "documentType": ext,
        "title": str(title or "").strip()[:120] or PurePath(name).stem[:120],
        "author": str(author or "").strip()[:120],
        "originalFilename": name[:180],
        "size": len(data),
        "fileHash": hashlib.sha256(data).hexdigest(),
        "contentHash": hashlib.sha256(text.encode()).hexdigest(),
        "contentVersion": 1,
        "structuredBlocks": blocks,
        "warnings": warnings,
    }
