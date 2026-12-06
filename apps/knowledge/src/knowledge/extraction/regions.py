# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""Recognize bibliography and appendix boundaries in document reading order."""

import re
from dataclasses import replace

from .models import PageText, Region

REFERENCES_HEADING = re.compile(
    r"(?:(?:[0-9]{1,2}\.?|[ivx]{1,4}\.)\s*)?"
    r"(?:references?(?: and notes| cited| list)?|bibliography|literature cited|works cited|cited literature"
    r"|tài liệu tham khảo|danh mục tài liệu tham khảo)\s*:?",
    re.IGNORECASE,
)
APPENDIX_HEADING = re.compile(
    r"(?:[A-Z0-9]{1,2}\.?\s+)?(?:appendix|appendices|phụ lục)(?:\s+[A-Z0-9]{1,4}\b)?"
    r"(?:\s*[:.–—-]\s*[^\n]*)?",
    re.IGNORECASE,
)
FIRST_ENTRY = re.compile(r"\[1\]\s*\S")
SECOND_ENTRY = re.compile(r"\[2\]\s*\S")
NUMBERED_ENTRY = re.compile(r"\[\d+\]\s*\S")


def assign_regions(pages: tuple[PageText, ...]) -> tuple[PageText, ...]:
    texts = [block.text.strip() for page in pages for block in page.paragraphs]
    references = {i for i, text in enumerate(texts) if REFERENCES_HEADING.fullmatch(text)}
    if not references:
        first_entry = next(
            (
                i
                for i, text in enumerate(texts)
                if FIRST_ENTRY.match(text) and any(SECOND_ENTRY.match(next_text) for next_text in texts[i + 1 : i + 15])
            ),
            None,
        )

        if first_entry is not None:
            references.add(first_entry)

    region: Region = "body"
    index = 0
    result = []
    for page in pages:
        paragraphs = []
        for block in page.paragraphs:
            if index in references:
                region = "references"
            elif APPENDIX_HEADING.fullmatch(texts[index]):
                region = "appendix"
            paragraphs.append(replace(block, region=region))
            index += 1
        result.append(replace(page, paragraphs=tuple(paragraphs)))
    return tuple(result)
