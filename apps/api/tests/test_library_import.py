from io import BytesIO
from zipfile import ZipFile

from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.api.server import create_app
from app.domain.knowledge.library_import import MIMES, PPT
from app.infrastructure.config import Settings

URL = "/api/knowledge/import-document"
HEADERS = {"Authorization": "Bearer import-test"}


def word_file():
    doc = Document()
    doc.core_properties.title = "Library test"
    doc.add_heading("First heading", level=2)
    doc.add_paragraph("Before table")
    doc.add_table(rows=1, cols=1).cell(0, 0).text = "Ordered cell"
    doc.add_paragraph("After table")
    stream = BytesIO()
    doc.save(stream)
    return stream.getvalue()


def pdf_file(with_text):
    writer = PdfWriter()
    for number in range(1, 3):
        page = writer.add_blank_page(200, 200)
        if with_text:
            page[NameObject("/Resources")] = DictionaryObject(
                {
                    NameObject("/Font"): DictionaryObject(
                        {
                            NameObject("/F1"): DictionaryObject(
                                {
                                    NameObject("/Type"): NameObject("/Font"),
                                    NameObject("/Subtype"): NameObject("/Type1"),
                                    NameObject("/BaseFont"): NameObject("/Helvetica"),
                                }
                            ),
                        }
                    ),
                }
            )
            stream = DecodedStreamObject()
            stream.set_data(f"BT /F1 12 Tf 20 60 Td (Page {number} text) Tj ET".encode())
            page[NameObject("/Contents")] = writer._add_object(stream)
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def powerpoint_file():
    output = BytesIO()
    with ZipFile(output, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr(
            "ppt/presentation.xml",
            f'<p:presentation xmlns:p="{PPT["p"]}" xmlns:r="{PPT["r"]}"><p:sldIdLst>'
            '<p:sldId id="257" r:id="second"/><p:sldId id="256" r:id="first"/>'
            "</p:sldIdLst></p:presentation>",
        )
        archive.writestr(
            "ppt/_rels/presentation.xml.rels",
            '<Relationships><Relationship Id="first" Target="slides/slide1.xml"/>'
            '<Relationship Id="second" Target="slides/slide2.xml"/></Relationships>',
        )
        for number in (1, 2):
            archive.writestr(
                f"ppt/slides/slide{number}.xml",
                f'<p:sld xmlns:p="{PPT["p"]}" xmlns:a="{PPT["a"]}"><p:sp>'
                '<p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>'
                f"<p:txBody><a:p><a:r><a:t>Slide {number}</a:t></a:r></a:p></p:txBody></p:sp>"
                f'<a:p><a:pPr lvl="1"/><a:r><a:t>Bullet {number}</a:t></a:r></a:p></p:sld>',
            )
    return output.getvalue()


def client(limit=20 * 1024 * 1024):
    return TestClient(create_app(Settings(api_token="import-test", max_file_bytes=limit)))


def upload(api, extension, data):
    return api.post(
        URL, headers=HEADERS, files={"file": (f"sample.{extension}", data, MIMES[extension])}
    )


def test_word_order_heading_hash_and_authentication():
    api = client()
    data = word_file()
    assert api.post(URL, files={"file": ("x.docx", data)}).status_code == 401
    response = upload(api, "docx", data)
    assert response.status_code == 200
    result = response.json()
    assert result["title"] == "Library test"
    assert [block["text"] for block in result["structuredBlocks"]] == [
        "First heading",
        "Before table",
        "Ordered cell",
        "After table",
    ]
    assert result["structuredBlocks"][0]["level"] == 2
    assert result["structuredBlocks"][2]["rows"] == [["Ordered cell"]]
    assert upload(api, "docx", data).json() == result


def test_pdf_boundaries_and_scans():
    api = client()
    result = upload(api, "pdf", pdf_file(True))
    assert result.status_code == 200
    assert [(block["page"], block["text"]) for block in result.json()["structuredBlocks"]] == [
        (1, ""),
        (1, "Page 1 text"),
        (2, ""),
        (2, "Page 2 text"),
    ]
    scan = upload(api, "pdf", pdf_file(False))
    assert scan.status_code == 200
    assert "OCR" in scan.json()["warnings"][0]
    assert [block["page"] for block in scan.json()["structuredBlocks"]] == [1, 2]


def test_powerpoint_follows_presentation_relationship_order():
    response = upload(client(), "pptx", powerpoint_file())
    assert response.status_code == 200
    assert [(b["type"], b["text"], b["slide"]) for b in response.json()["structuredBlocks"]] == [
        ("slide", "Slide 2", 1),
        ("bullet", "Bullet 2", 1),
        ("slide", "Slide 1", 2),
        ("bullet", "Bullet 1", 2),
    ]


def test_rejects_malformed_mislabeled_and_oversized_files():
    api = client()
    assert upload(api, "docx", b"fake").status_code == 422
    assert upload(api, "pptx", word_file()).status_code == 422
    assert upload(client(8), "pdf", b"%PDF-12345").status_code == 413
    assert (
        api.post(URL, headers=HEADERS, files={"file": ("x.pdf", b"bad", "text/plain")}).status_code
        == 415
    )
