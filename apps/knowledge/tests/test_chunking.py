# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

from __future__ import annotations

import hashlib
from pathlib import Path
from uuid import UUID

from pdfgen import Run, build, gray_image, scan_page, text_page, two_column_page

from knowledge.chunking import ProcessedPdf, chunk_pages, process_pdf
from knowledge.extraction import PageText, Paragraph, PdfRejected, Region

_SOURCE_ID = UUID("ABCDEF01-A234-4000-8000-000000000000")


def _page(page: int, *blocks: tuple[str, Region]) -> PageText:
    text = "\n\n".join(part for part, _ in blocks)
    offset = 0
    paragraphs = []
    for paragraph, (part, region) in enumerate(blocks):
        end = offset + len(part)
        paragraphs.append(Paragraph(paragraph, offset, end, part, region))
        offset = end + 2
    return PageText(page, text, tuple(paragraphs))


def _words(word: str, count: int) -> str:
    return " ".join([word] * count)


def test_chunk_text_matches_page_slice() -> None:
    page = _page(1, ("Thân bài đà 🧪.", "body"), (_words("chunk", 600), "body"))
    chunks = chunk_pages(_SOURCE_ID, [page])
    assert len(chunks) == 1
    assert chunks[0].text == page.text[chunks[0].char_start : chunks[0].char_end]
    assert chunks[0].token_count == 605


def test_chunk_key() -> None:
    page = _page(2, ("Giới thiệu. 🧪", "body"), ("References", "references"))
    chunks = chunk_pages(_SOURCE_ID, [page])
    reference = chunks[1]
    assert (reference.page, reference.paragraph, reference.char_start) == (2, 1, len("Giới thiệu. 🧪\n\n"))
    expected = b"abcdef01-a234-4000-8000-000000000000|2|1|15"
    assert reference.chunk_key == hashlib.sha256(expected).digest()
    assert len(reference.chunk_key) == 32


def test_no_empty_chunks() -> None:
    pages = [_page(1), _page(2, ("  ", "body")), _page(3, ("Content.", "body")), _page(4)]
    assert [c.page for c in chunk_pages(_SOURCE_ID, pages)] == [3]


def test_chunks_never_span_pages() -> None:
    pages = [_page(1, ("One paragraph begins", "body")), _page(2, ("and continues here.", "body"))]
    chunks = chunk_pages(_SOURCE_ID, pages)
    assert [(c.page, c.paragraph, c.char_start, c.text) for c in chunks] == [
        (1, 0, 0, "One paragraph begins"),
        (2, 0, 0, "and continues here."),
    ]


def test_long_paragraph_split_by_sentence() -> None:
    sentences = [_words(word, 399) + "." for word in ("first", "second", "third", "fourth", "fifth")]
    page = _page(1, (" ".join(sentences), "body"))
    chunks = chunk_pages(_SOURCE_ID, [page])
    assert [c.text for c in chunks] == [" ".join(sentences[:2]), " ".join(sentences[2:4]), sentences[4]]
    assert [c.token_count for c in chunks] == [800, 800, 400]
    assert len({c.chunk_key for c in chunks}) == len(chunks)
    assert all(c.paragraph == 0 and c.text == page.text[c.char_start : c.char_end] for c in chunks)


def test_overlap_within_page() -> None:
    texts = [
        _words(word, count)
        for word, count in zip(
            ["first", "second", "third", "fourth", "fifth"],
            [350, 300, 400, 550, 200],
            strict=True,
        )
    ]
    page = _page(1, *((text, "body") for text in texts))
    next_page = _page(2, (texts[0], "body"))
    chunks = chunk_pages(_SOURCE_ID, [page, next_page])
    assert [c.paragraph for c in chunks] == [0, 1, 3, 0]
    assert chunks[1].text.startswith(texts[1])
    assert chunks[1].char_start == page.paragraphs[1].char_start
    assert chunks[-1].page == 2
    single = _page(1, (_words("first", 700), "body"), (_words("second", 250), "body"))
    assert [c.paragraph for c in chunk_pages(_SOURCE_ID, [single])] == [0, 1]


def test_chunk_has_single_region() -> None:
    page = _page(1, ("Body", "body"), ("References", "references"), ("Appendix", "appendix"))
    assert [(c.region, c.text) for c in chunk_pages(_SOURCE_ID, [page])] == [
        ("body", "Body"),
        ("references", "References"),
        ("appendix", "Appendix"),
    ]


def test_deterministic() -> None:
    pages = [_page(1, (_words("first", 450), "body"), (_words("second", 250), "body"), (_words("third", 300), "body"))]
    first = chunk_pages(_SOURCE_ID, pages)
    assert chunk_pages(_SOURCE_ID, pages) == first
    assert len({c.chunk_key for c in first}) == len(first)


def test_end_to_end_layouts(tmp_path: Path) -> None:
    begins = "This paragraph begins on page two"
    continues = "and continues on page three."
    body = [f"Sentence {i} is long enough to form part of the text layer in this PDF." for i in range(10)]
    first = text_page([*body, "A micro-", "scope is useful."])
    second = two_column_page(
        [f"LEFT {i} sample text for column one." for i in range(10)],
        [f"RIGHT {i} sample text for column two." for i in range(10)] + [begins],
        row_major=True,
        right_first=True,
    )
    third = text_page(
        [
            continues,
            *body,
            "References",
            "[1] Source one",
            "[2] Source two",
            "Appendix A: Data",
            "Supplementary measurements.",
        ]
    )
    for i, page in enumerate((first, second, third), 1):
        page.runs += [Run(72, 815, "Journal header"), Run(72, 35, "Journal footer"), Run(290, 20, str(i))]
    path = tmp_path / "layouts.pdf"
    path.write_bytes(build([first, second, third]))
    result = process_pdf(path, _SOURCE_ID)
    assert isinstance(result, ProcessedPdf), result
    assert result.extractor_version == "pdfium@1"
    assert result.page_count == len(result.pages) == 3
    assert "microscope" in result.pages[0].text
    assert result.pages[1].text.index("LEFT 9") < result.pages[1].text.index("RIGHT 0")
    assert result.pages[1].paragraphs[-1].text.endswith(begins)
    assert result.pages[2].paragraphs[0].text.startswith(continues)
    assert all("Journal" not in page.text for page in result.pages)
    assert {chunk.region for chunk in result.chunks} == {"body", "references", "appendix"}
    assert len({chunk.chunk_key for chunk in result.chunks}) == len(result.chunks)
    for chunk in result.chunks:
        page = result.pages[chunk.page - 1]
        assert 0 <= chunk.char_start < chunk.char_end <= len(page.text)
        assert chunk.text == page.text[chunk.char_start : chunk.char_end]
        assert chunk.region == page.paragraphs[chunk.paragraph].region
        key = f"{_SOURCE_ID}|{chunk.page}|{chunk.paragraph}|{chunk.char_start}".encode()
        assert chunk.chunk_key == hashlib.sha256(key).digest()
    assert process_pdf(path, _SOURCE_ID) == result

    path.write_bytes(build([scan_page(gray_image(16, 16))]))
    rejected = process_pdf(path, _SOURCE_ID)
    assert isinstance(rejected, PdfRejected) and rejected.error_code == "no_text_layer"
