from app.errors import AppError


def focused_evidence(focus):
    """Resolve quotes within the browser-supplied passage using UTF-16 offsets."""
    items = []
    for index, passage in enumerate(focus.passages, 1):
        encoded = passage.text.encode("utf-16-le")
        fragment = passage.quote.encode("utf-16-le")
        quote_start = 2 * passage.quote_offset
        if encoded[quote_start:quote_start + len(fragment)] != fragment:
            raise AppError("ANCHOR_CHANGED", "保存的原文与选段不符，请重新选择。", 409)
        items.append({
            "id": f"reading:{index}", "title": focus.title, "url": "", "content": passage.text,
            "section_summary": passage.summary, "coverage": passage.label,
            "anchor": {"document_id": focus.document_id, "version": focus.version,
                       "origin": focus.origin, "offset": passage.offset + passage.quote_offset, "quote_offset": passage.quote_offset, "quote": passage.quote},
        })
    return items
