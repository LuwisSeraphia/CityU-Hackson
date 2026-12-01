"""Convert an isolated copy of a presentation to PDF for visual reading."""

import io
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

from lxml import etree
from pypdf import PdfReader

from app.domain.knowledge.library_import import check_archive, slide_blocks, xml_part
from app.errors import AppError


def libreoffice_command():
    configured = os.environ.get("LIBREOFFICE_PATH")
    if configured and Path(configured).is_file():
        return configured
    command = shutil.which("soffice")
    if command:
        return command
    standard = (
        Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "LibreOffice/program/soffice.com"
    )
    if standard.is_file():
        return str(standard)
    raise AppError(
        "CONVERTER_UNAVAILABLE", "未找到 LibreOffice，暂时无法渲染 PowerPoint 原件。", 503
    )


def safe_presentation_copy(data, path):
    with (
        zipfile.ZipFile(io.BytesIO(data)) as source,
        zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as copy,
    ):
        for name in source.namelist():
            if name.lower().endswith("vbaproject.bin"):
                raise AppError(
                    "PRESENTATION_UNSUPPORTED", "当前不支持带宏的 PowerPoint 文件。", 422
                )
            if name.endswith(".rels"):
                root = xml_part(source, name)
                for item in list(root):
                    if item.get("TargetMode", "").casefold() == "external":
                        root.remove(item)
                copy.writestr(name, etree.tostring(root, encoding="UTF-8"))
            else:
                copy.writestr(name, source.read(name))


def render_presentation(data, limit):
    if len(data) > limit:
        raise AppError("FILE_TOO_LARGE", "文件超过上传大小限制。", 413)
    try:
        check_archive(data, "ppt/presentation.xml")
        slides = []
        slide_blocks(
            data,
            lambda _, kind, text, **metadata: (
                slides.append(metadata["slide"]) if kind == "slide" else None
            ),
        )
        if not slides:
            raise ValueError("empty presentation")
    except AppError:
        raise
    except Exception as exc:
        raise AppError("FILE_PARSE_FAILED", "无法读取 PowerPoint 文件。", 422) from exc
    executable = libreoffice_command()
    try:
        with tempfile.TemporaryDirectory(prefix="office-presentation-") as directory:
            root = Path(directory)
            profile = root / "profile"
            (profile / "user").mkdir(parents=True)
            (profile / "user" / "registrymodifications.xcu").write_text(
                '<oor:items xmlns:oor="http://openoffice.org/2001/registry">'
                '<item oor:path="/org.openoffice.Office.Common/Security/Scripting">'
                '<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>'
                "</item></oor:items>",
                encoding="utf-8",
            )
            source = root / "slides.pptx"
            safe_presentation_copy(data, source)
            subprocess.run(
                [
                    executable,
                    f"-env:UserInstallation={profile.as_uri()}",
                    "--headless",
                    "--convert-to",
                    'pdf:impress_pdf_Export:{"ExportHiddenSlides":{"type":"boolean","value":"true"}}',
                    "--outdir",
                    str(root),
                    str(source),
                ],
                timeout=90,
                check=True,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            pdf = root / "slides.pdf"
            if pdf.stat().st_size > 40 * 1024 * 1024:
                raise AppError("FILE_TOO_LARGE", "转换后的 PowerPoint 预览过大。", 413)
            result = pdf.read_bytes()
            if len(PdfReader(io.BytesIO(result)).pages) != len(slides):
                raise ValueError("slide and page count differ")
            return result
    except AppError:
        raise
    except subprocess.TimeoutExpired as exc:
        raise AppError("PRESENTATION_RENDER_TIMEOUT", "PowerPoint 转换超时。", 504) from exc
    except Exception as exc:
        raise AppError(
            "PRESENTATION_RENDER_FAILED", "PowerPoint 无法转换为与原幻灯片逐页对应的 PDF。", 422
        ) from exc
