# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""Page and paragraph types shared by extraction and chunking."""

from dataclasses import dataclass
from typing import Literal

type Region = Literal["body", "references", "appendix"]


@dataclass(frozen=True)
class Paragraph:
    paragraph: int
    char_start: int
    char_end: int
    text: str
    region: Region = "body"


@dataclass(frozen=True)
class PageText:
    page: int
    text: str
    paragraphs: tuple[Paragraph, ...]


@dataclass(frozen=True)
class PdfExtracted:
    page_count: int
    extractor_version: str
    pages: tuple[PageText, ...]
