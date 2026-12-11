# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""Reconstruct reading order and paragraph offsets from PDFium character boxes."""

from __future__ import annotations

import re
import statistics
import unicodedata
from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, replace
from itertools import pairwise
from typing import TYPE_CHECKING

from .models import PageText, Paragraph
from .regions import APPENDIX_HEADING, NUMBERED_ENTRY, REFERENCES_HEADING, assign_regions

if TYPE_CHECKING:
    from pypdfium2 import PdfPage, PdfTextPage  # type: ignore[import-untyped]

_HYPHEN_MARKER = "\ufffe"
_HYPHEN_END = re.compile(r"[^\W\d_]-$")
_PAGE_NUMBER = re.compile(r"(?:(?:page|trang)\s+)?\d+(?:\s*(?:/|of)\s*\d+)?", re.IGNORECASE)


@dataclass(frozen=True)
class Segment:
    left: float
    right: float
    top: float
    bottom: float
    text: str
    column: str = "single"

    @property
    def height(self) -> float:
        return max(self.bottom - self.top, 1.0)


def _segments(text_page: PdfTextPage, raw_text: str, origin_x: float, origin_y: float) -> list[Segment]:
    import pypdfium2.raw as pdfium_c  # type: ignore[import-untyped]

    if not raw_text:
        return []
    bmp_text = all(ord(char) <= 0xFFFF for char in raw_text)
    segments: list[Segment] = []
    text: list[str] = []
    box: list[float] = []
    last_right = 0.0

    def flush() -> None:
        line = "".join(text).strip(" ")
        if box and line:
            segments.append(Segment(box[0], box[1], box[2], box[3], line))
        text.clear()
        box.clear()

    for index in range(text_page.count_chars()):
        code = pdfium_c.FPDFText_GetUnicode(text_page, index)
        char = chr(code) if 0 < code <= 0x10FFFF else "\ufffd"
        if bmp_text:
            raw_index = pdfium_c.FPDFText_GetTextIndexFromCharIndex(text_page, index)
            if 0 <= raw_index < len(raw_text):
                char = raw_text[raw_index]
        if char in "\r\n":
            flush()
            continue
        if char == _HYPHEN_MARKER or (code == 2 and pdfium_c.FPDFText_IsHyphen(text_page, index) == 1):
            # PDFium suppresses the newline at a discretionary line-end hyphen.
            text.append(_HYPHEN_MARKER)
            flush()
            continue
        angle = pdfium_c.FPDFText_GetCharAngle(text_page, index)
        if 0.1 < angle < 6.18:
            continue
        if char == " " and pdfium_c.FPDFText_IsGenerated(text_page, index) == 1:
            if text:
                text.append(char)
            continue

        left, bottom, right, top = text_page.get_charbox(index, loose=True)
        left, right = left - origin_x, right - origin_x
        top, bottom = origin_y - top, origin_y - bottom
        height = max(bottom - top, 1.0)
        if box and (
            left - last_right > max(6.0, 0.9 * height) or left < box[0] - height or abs(top - box[2]) > 0.55 * height
        ):
            flush()
        if not box:
            box.extend([left, right, top, bottom])
        else:
            # Some PDFs position each word separately without encoding a space.
            if left - last_right > 0.22 * height and text[-1] != " " and char != " ":
                text.append(" ")
            box[0], box[1] = min(box[0], left), max(box[1], right)
            box[2], box[3] = min(box[2], top), max(box[3], bottom)
        text.append(char)
        last_right = right
    flush()
    return segments


def _margin_key(segment: Segment, height: float) -> tuple[int, str] | None:
    if segment.top >= height * 0.12 and segment.bottom <= height * 0.88:
        return None
    text = segment.text.strip().casefold()
    if _PAGE_NUMBER.fullmatch(text):
        return round(segment.top / 4), "#"
    return round(segment.top / 4), text


def _drop_furniture(pages: list[list[Segment]], heights: list[float]) -> list[list[Segment]]:
    occurrences = Counter(
        key
        for segments, height in zip(pages, heights, strict=True)
        for key in {_margin_key(segment, height) for segment in segments} - {None}
    )
    repeated = {key for key, count in occurrences.items() if count >= 2 and count * 2 >= len(pages)}
    return [
        [segment for segment in segments if _margin_key(segment, height) not in repeated]
        for segments, height in zip(pages, heights, strict=True)
    ]


def _column_bands(
    ordered: list[Segment],
    gutter: float,
) -> Iterator[tuple[list[Segment], list[Segment], Segment | None]]:
    left: list[Segment] = []
    right: list[Segment] = []
    for segment in ordered:
        if segment.right <= gutter:
            left.append(segment)
        elif segment.left >= gutter:
            right.append(segment)
        else:
            yield left, right, segment
            left, right = [], []
    yield left, right, None


def _aligned_lines(segments: list[Segment]) -> int:
    return max(Counter(round(s.left / 4) for s in segments).values(), default=0)


def _find_gutter(ordered: list[Segment], left_edge: float, right_edge: float) -> float | None:
    """Find a gap supported by aligned, vertically overlapping text inside a band."""
    width = right_edge - left_edge
    lower = left_edge + 0.18 * width
    upper = right_edge - 0.18 * width
    # Isolated glyphs and short labels carry too little evidence to establish a column.
    lines = [s for s in ordered if s.right - s.left >= 3 * s.height]
    edges = sorted({lower, upper, *(x for s in lines for x in (s.left, s.right) if lower < x < upper)})
    center = (left_edge + right_edge) / 2
    best = (0.0, 0, 0.0, 0.0)
    gutter = None
    for start, end in pairwise(edges):
        x = (start + end) / 2
        support = 0
        gaps = []
        for left, right, _ in _column_bands(lines, x):
            aligned = min(_aligned_lines(left), _aligned_lines(right))
            if aligned < 2 or aligned * 2 < min(len(left), len(right)):
                continue
            if left[0].top >= right[-1].bottom or right[0].top >= left[-1].bottom:
                continue
            gap = min(s.left for s in right) - max(s.right for s in left)
            if gap >= 6:
                support += aligned
                gaps.append(gap)
        if support:
            crossing = sum(s.left < x < s.right for s in lines)
            score = (support - 0.4 * crossing, support, min(gaps), -abs(x - center))
            if score > best:
                best, gutter = score, x
    return gutter


def _read_order(segments: list[Segment], width: float) -> list[Segment]:
    ordered = sorted(segments, key=lambda s: (round(s.top / 3), s.left))
    gutter = _find_gutter(ordered, 0, width)
    if gutter is None:
        return ordered

    result: list[Segment] = []
    for left, right, spanning in _column_bands(ordered, gutter):
        for column, edge1, edge2 in ((left, 0, gutter), (right, gutter, width)):
            # A sidebar can accompany a two-column body below a full-width abstract.
            inner = _find_gutter(column, edge1, edge2)
            if inner is None:
                result.extend(replace(s, column=str(edge1)) for s in column)
            else:
                for inner_left, inner_right, inner_spanning in _column_bands(column, inner):
                    result.extend(replace(s, column=str(edge1)) for s in inner_left)
                    result.extend(replace(s, column=str(inner)) for s in inner_right)
                    if inner_spanning is not None:
                        result.append(replace(inner_spanning, column=f"band:{edge1}"))
        if spanning is not None:
            result.append(spanning)
    return result


def _standalone(text: str) -> bool:
    return bool(REFERENCES_HEADING.fullmatch(text) or APPENDIX_HEADING.fullmatch(text))


def _paragraph_texts(ordered: list[Segment]) -> list[str]:
    if not ordered:
        return []

    # Estimate ordinary baseline spacing without column jumps or widely separated blocks.
    steps = [
        following.top - previous.top
        for previous, following in pairwise(ordered)
        if previous.column == following.column
        and 0.5 * previous.height < following.top - previous.top <= 1.8 * previous.height
    ]
    leading = statistics.median(steps) if steps else statistics.median(s.height for s in ordered) * 1.15
    paragraphs: list[str] = []
    current = ""
    previous = ordered[0]
    for line in ordered:
        text = unicodedata.normalize("NFC", line.text)
        previous_text = unicodedata.normalize("NFC", previous.text)
        step = line.top - previous.top
        same_row = abs(step) <= 0.4 * previous.height
        starts_block = previous.column != line.column or (
            not same_row
            and (
                step < 0
                or step > 1.5 * leading
                or line.left - previous.left > 0.75 * line.height
                or _standalone(previous_text)
                or _standalone(text)
                or NUMBERED_ENTRY.match(text)
            )
        )
        if not current or starts_block:
            if current:
                paragraphs.append(current.replace(_HYPHEN_MARKER, ""))
            current = text
        elif not same_row and (
            current.endswith(_HYPHEN_MARKER) or (_HYPHEN_END.search(current) and text[:1].islower())
        ):
            current = current[:-1] + text
        else:
            current += " " + text
        previous = line
    if current:
        paragraphs.append(current.replace(_HYPHEN_MARKER, ""))
    return [unicodedata.normalize("NFC", p) for p in paragraphs if p]


def extract_pages(
    loaded_pages: Sequence[tuple[PdfPage, PdfTextPage]],
    raw_pages: Sequence[str],
) -> tuple[PageText, ...]:
    geometries = [page.get_bbox() for page, _ in loaded_pages]
    widths = [right - left for left, _, right, _ in geometries]
    heights = [top - bottom for _, bottom, _, top in geometries]
    segments = [
        _segments(text_page, raw, left, top)
        for (_, text_page), raw, (left, _, _, top) in zip(loaded_pages, raw_pages, geometries, strict=True)
    ]
    pages: list[PageText] = []
    for number, (segments_on_page, width) in enumerate(zip(_drop_furniture(segments, heights), widths, strict=True), 1):
        paragraphs = _paragraph_texts(_read_order(segments_on_page, width))
        offset = 0
        blocks = []
        for index, text in enumerate(paragraphs):
            end = offset + len(text)
            blocks.append(Paragraph(index, offset, end, text))
            offset = end + 2
        pages.append(PageText(number, "\n\n".join(paragraphs), tuple(blocks)))
    return assign_regions(tuple(pages))
