# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""PID-00051 page-local chunks and stable source positions."""

from __future__ import annotations

import hashlib
import os
import re
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from itertools import groupby
from uuid import UUID

from knowledge.extraction import PageText, Paragraph, PdfRejected, Region, extract_pdf

_MAX_TOKENS = 800
_TOKEN = re.compile(r"\w+|[^\w\s]")
_SENTENCE_END = re.compile(r"""[.!?…]+["'”’»)]*(?=\s|$)""")


@dataclass(frozen=True)
class Chunk:
    page: int
    paragraph: int
    char_start: int
    char_end: int
    region: Region
    token_count: int
    chunk_key: bytes
    text: str


@dataclass(frozen=True)
class ProcessedPdf:
    page_count: int
    extractor_version: str
    pages: tuple[PageText, ...]
    chunks: tuple[Chunk, ...]


def _count_tokens(text: str) -> int:
    return sum(1 for _ in _TOKEN.finditer(text))


def _sentence_spans(text: str) -> Iterator[tuple[int, int]]:
    start = 0
    for end in [*(match.end() for match in _SENTENCE_END.finditer(text)), len(text)]:
        sentence = text[start:end]
        if sentence.strip():
            yield start + len(sentence) - len(sentence.lstrip()), start + len(sentence.rstrip())
        start = end


def _split_long_paragraph(block: Paragraph) -> Iterator[tuple[int, int]]:
    start = end = tokens = 0
    for sentence_start, sentence_end in _sentence_spans(block.text):
        sentence_tokens = _count_tokens(block.text[sentence_start:sentence_end])
        if tokens and tokens + sentence_tokens > _MAX_TOKENS:
            yield block.char_start + start, block.char_start + end
            tokens = 0
        if not tokens:
            start = sentence_start
        end = sentence_end
        tokens += sentence_tokens
    if end > start:
        yield block.char_start + start, block.char_start + end


def _chunk(
    source_document_id: UUID,
    page: PageText,
    block: Paragraph,
    start: int,
    end: int,
) -> Chunk:
    text = page.text[start:end]
    key = hashlib.sha256(f"{source_document_id}|{page.page}|{block.paragraph}|{start}".encode()).digest()
    return Chunk(page.page, block.paragraph, start, end, block.region, _count_tokens(text), key, text)


def _chunk_region(source_document_id: UUID, page: PageText, blocks: list[Paragraph]) -> Iterator[Chunk]:
    current: list[Paragraph] = []
    for block in blocks:
        if _count_tokens(block.text) > _MAX_TOKENS:
            if current:
                yield _chunk(source_document_id, page, current[0], current[0].char_start, current[-1].char_end)
                current.clear()
            for start, end in _split_long_paragraph(block):
                yield _chunk(source_document_id, page, block, start, end)
            continue

        if current and _count_tokens(page.text[current[0].char_start : block.char_end]) > _MAX_TOKENS:
            yield _chunk(source_document_id, page, current[0], current[0].char_start, current[-1].char_end)
            overlap = current[-1]
            fits = _count_tokens(page.text[overlap.char_start : block.char_end]) <= _MAX_TOKENS
            current = [overlap] if len(current) > 1 and fits else []
        current.append(block)
    if current:
        yield _chunk(source_document_id, page, current[0], current[0].char_start, current[-1].char_end)


def chunk_pages(source_document_id: UUID, pages: Sequence[PageText]) -> tuple[Chunk, ...]:
    """Chunk cleaned NFC pages in reading order using Unicode code-point offsets."""
    return tuple(
        chunk
        for page in pages
        for _, blocks in groupby((block for block in page.paragraphs if block.text.strip()), key=lambda b: b.region)
        for chunk in _chunk_region(source_document_id, page, list(blocks))
    )


def process_pdf(path: str | os.PathLike[str], source_document_id: UUID) -> ProcessedPdf | PdfRejected:
    """Check a PDF, extract its pages and compute stable chunks for PID-00105."""
    result = extract_pdf(path)
    if isinstance(result, PdfRejected):
        return result
    return ProcessedPdf(
        result.page_count,
        result.extractor_version,
        result.pages,
        chunk_pages(source_document_id, result.pages),
    )
