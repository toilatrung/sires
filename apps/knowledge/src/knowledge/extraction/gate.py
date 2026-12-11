# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""Check PDF limits and text-layer coverage in an isolated PDFium process."""

from __future__ import annotations

import multiprocessing
import os
import unicodedata
from collections.abc import Callable
from contextlib import ExitStack
from dataclasses import dataclass
from multiprocessing.connection import Connection
from pathlib import Path
from threading import Thread
from typing import Literal, cast

from .models import PdfExtracted

MAX_BYTES = 52_428_800
MAX_PAGES = 500
MIN_CHARS = 200
TIMEOUT_SECONDS = 180.0
EXTRACTOR_VERSION = "pdfium@1"
_INVALID_CATEGORIES = {"Cc", "Cf", "Cs", "Co", "Cn"}

type ErrorCode = Literal["no_text_layer", "too_large", "too_many_pages", "corrupt"]


@dataclass(frozen=True)
class PdfRejected:
    error_code: ErrorCode
    reason: str
    file_size: int | None = None
    page_count: int | None = None
    text_page_count: int | None = None
    limit: int | None = None


@dataclass(frozen=True)
class GateAccepted:
    page_count: int
    text_page_count: int
    raw_pages: tuple[str, ...]


type _Result = PdfRejected | GateAccepted | PdfExtracted
type _Worker = Callable[[Connection, Path, bool], None]


def count_valid_chars(text: str) -> int:
    return sum(
        not char.isspace() and char != "\ufffd" and unicodedata.category(char) not in _INVALID_CATEGORIES
        for char in unicodedata.normalize("NFC", text)
    )


def _read_pdf(path: Path, extract: bool) -> _Result:
    import pypdfium2 as pdfium  # type: ignore[import-untyped]

    from .layout import extract_pages

    size = None
    page_count = None
    try:
        with path.open("rb") as source, ExitStack() as resources:
            if b"%PDF-" not in source.read(1024):
                return PdfRejected("corrupt", "Missing %PDF- in the first 1024 bytes")
            size = os.fstat(source.fileno()).st_size
            if size > MAX_BYTES:
                return PdfRejected("too_large", "PDF exceeds the byte limit", file_size=size, limit=MAX_BYTES)

            source.seek(0)
            document = pdfium.PdfDocument(source)
            resources.callback(document.close)
            page_count = len(document)
            if page_count == 0:
                return PdfRejected("corrupt", "PDF has no pages", file_size=size, page_count=page_count)
            if page_count > MAX_PAGES:
                return PdfRejected(
                    "too_many_pages",
                    "PDF exceeds the page limit",
                    file_size=size,
                    page_count=page_count,
                    limit=MAX_PAGES,
                )

            raw_pages: list[str] = []
            loaded_pages = []
            for page in document:
                text_page = page.get_textpage()
                raw_pages.append(text_page.get_text_range(0, text_page.count_chars(), errors="replace"))
                if extract:
                    loaded_pages.append((page, text_page))
                else:
                    page.close()

            text_page_count = sum(count_valid_chars(raw) >= MIN_CHARS for raw in raw_pages)
            if text_page_count * 5 < page_count * 4:
                return PdfRejected(
                    "no_text_layer",
                    "Fewer than 80% of pages have at least 200 valid characters",
                    file_size=size,
                    page_count=page_count,
                    text_page_count=text_page_count,
                    limit=MIN_CHARS,
                )
            if extract:
                pages = extract_pages(loaded_pages, raw_pages)
                return PdfExtracted(page_count, EXTRACTOR_VERSION, pages)
            return GateAccepted(page_count, text_page_count, tuple(raw_pages))
    except (OSError, pdfium.PdfiumError) as exc:
        return PdfRejected("corrupt", str(exc), file_size=size, page_count=page_count)


def _worker(connection: Connection, path: Path, extract: bool) -> None:
    with connection:
        connection.send(_read_pdf(path, extract))


def _isolated(
    path: Path,
    *,
    extract: bool,
    timeout: float = TIMEOUT_SECONDS,
    worker: _Worker = _worker,
) -> _Result:
    context = multiprocessing.get_context("spawn")
    receiver, sender = context.Pipe(duplex=False)
    process = context.Process(target=worker, args=(sender, path, extract), daemon=True)
    result: _Result | None = None

    def receive() -> None:
        nonlocal result
        try:
            result = cast(_Result, receiver.recv())
        except (EOFError, OSError):
            pass

    with receiver, sender:
        try:
            process.start()
        except OSError as exc:
            return PdfRejected("corrupt", f"Could not start PDF worker: {exc}")
        sender.close()
        # Drain large results while the worker is running. Killing the sender releases an incomplete read.
        reader = Thread(target=receive)
        reader.start()
        try:
            process.join(timeout)
            if process.is_alive():
                return PdfRejected("corrupt", "PDF worker timed out")
        finally:
            if process.is_alive():
                process.kill()
            process.join()
            reader.join()
            exitcode = process.exitcode
            process.close()

        if exitcode != 0 or result is None:
            return PdfRejected("corrupt", f"PDF worker exited without a result (code {exitcode})")
        return result


def check_pdf(path: str | os.PathLike[str]) -> GateAccepted | PdfRejected:
    """Return the gate decision and the raw PDFium text on success."""
    return cast(GateAccepted | PdfRejected, _isolated(Path(path), extract=False))


def extract_pdf(path: str | os.PathLike[str]) -> PdfExtracted | PdfRejected:
    """Check and extract a PDF in the same worker and within the same timeout."""
    return cast(PdfExtracted | PdfRejected, _isolated(Path(path), extract=True))
