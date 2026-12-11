# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

from __future__ import annotations

import os
import time
from dataclasses import fields
from multiprocessing.connection import Connection
from pathlib import Path
from typing import get_args
from uuid import UUID

import pypdfium2
import pytest
import yaml
from pdfgen import Page, Run, build, gray_image, scan_page, text_page, two_column_page

from knowledge.chunking import ProcessedPdf, process_pdf
from knowledge.extraction import GateAccepted, PageText, Paragraph, PdfExtracted, PdfRejected, check_pdf, extract_pdf
from knowledge.extraction.gate import MAX_BYTES, ErrorCode, _isolated, _read_pdf, count_valid_chars
from knowledge.extraction.regions import assign_regions

_LINES = [f"Line {i} contains enough ordinary words for a generated PDF text layer." for i in range(10)]
_SAMPLE_ID = UUID("12345678-90ab-cdef-8123-456789abcdef")

# Gate decisions measured by SPK-05 at N=200 (PID-00028 report 3.7 and 3.8).
_ORIGINAL = """
    cs-acl-unicoder cs-acl-usersim econ-heliyon-remittance econ-plos-monetary math-arxiv-fracture
    math-arxiv-harmonic med-bmc-creatine phys-arxiv-backflow phys-arxiv-gaugeqmc phys-scirep-taviscummings
    psy-front-anxiety scan-jpl-tr32277 scan-naca-rmh58e28 scan-naca-tn3761 vi-ssh-cuchi vi-ssh-tayson
""".split()
_DERIVED = {
    "ok": """
        econ-heliyon-remittance~ocr math-arxiv-fracture~ocr vi-ssh-cuchi~ocr gen~pages500 gen~size_limit
    """.split(),
    "no_text_layer": """
        med-bmc-creatine~scan med-bmc-creatine~scan_stamp psy-front-anxiety~scan psy-front-anxiety~scan_stamp
        psy-front-anxiety~scan_cover econ-heliyon-remittance~scan econ-plos-monetary~scan econ-plos-monetary~scan_stamp
        phys-scirep-taviscummings~scan phys-arxiv-gaugeqmc~scan phys-arxiv-backflow~scan phys-arxiv-backflow~scan_stamp
        phys-arxiv-backflow~scan_cover math-arxiv-harmonic~scan math-arxiv-harmonic~scan_stamp math-arxiv-fracture~scan
        cs-acl-usersim~scan cs-acl-unicoder~scan cs-acl-unicoder~scan_stamp vi-ssh-cuchi~scan vi-ssh-cuchi~scan_stamp
        vi-ssh-cuchi~scan_cover vi-ssh-tayson~scan vi-ssh-tayson~scan_stamp
    """.split(),
    "corrupt": """
        phys-scirep-taviscummings~trunc50 phys-scirep-taviscummings~trunc90 math-arxiv-harmonic~prefix2k
        cs-acl-usersim~trunc50 cs-acl-usersim~trunc90 vi-ssh-tayson~trunc50 vi-ssh-tayson~trunc90
        gen~garbage gen~html gen~empty gen~encrypted
    """.split(),
    "too_many_pages": ["gen~pages501"],
    "too_large": ["gen~size_over"],
}


def _write(path: Path, data: bytes) -> Path:
    path.write_bytes(data)
    return path


def _page(path: Path, page: Page) -> PageText:
    result = extract_pdf(_write(path, build([page])))
    assert isinstance(result, PdfExtracted), result
    return result.pages[0]


@pytest.mark.parametrize("with_cover", [False, True])
@pytest.mark.parametrize("stamp", [None, "Download banner " + "x" * 78])
def test_scan_without_text_layer_is_rejected(tmp_path: Path, with_cover: bool, stamp: str | None) -> None:
    pages = [scan_page(gray_image(16, 16), stamp=stamp)] * 10
    if with_cover:
        pages[0] = text_page(_LINES)
    result = check_pdf(_write(tmp_path / "scan.pdf", build(pages)))
    assert isinstance(result, PdfRejected)
    assert (result.error_code, result.text_page_count, result.page_count, result.limit) == (
        "no_text_layer",
        int(with_cover),
        10,
        200,
    )


@pytest.mark.parametrize("qualified", [7, 8])
def test_text_layer_rule_boundaries(tmp_path: Path, qualified: int) -> None:
    exact = text_page(["a" * 40] * 5)
    short = text_page(["a" * 40] * 4 + ["b" * 39])
    pages = [exact] * qualified + [short] + [Page()] * (9 - qualified)
    result = check_pdf(_write(tmp_path / "boundary.pdf", build(pages)))
    assert result.page_count == 10
    assert result.text_page_count == qualified
    if qualified == 8:
        assert isinstance(result, GateAccepted)
        assert count_valid_chars(result.raw_pages[0]) == 200
        assert count_valid_chars(result.raw_pages[8]) == 199
        assert result.raw_pages[9] == ""
        extracted = extract_pdf(tmp_path / "boundary.pdf")
        assert isinstance(extracted, PdfExtracted)
        assert extracted.pages[9].paragraphs == ()
    else:
        assert isinstance(result, PdfRejected) and result.error_code == "no_text_layer"


def test_ocr_scan_is_accepted(tmp_path: Path) -> None:
    layer = [Run(72, 760 - 13 * i, text, invisible=True) for i, text in enumerate(_LINES)]
    scan = scan_page(gray_image(16, 16), ocr=layer)
    result = check_pdf(_write(tmp_path / "ocr.pdf", build([scan])))
    assert isinstance(result, GateAccepted)
    assert (result.text_page_count, result.page_count) == (1, 1)
    assert "Line 0" in result.raw_pages[0]


def test_size_limit(tmp_path: Path) -> None:
    pages = [text_page(_LINES)]
    padding = MAX_BYTES - len(build(pages, padding=1)) + 1
    data = build(pages, padding=padding)
    data = build(pages, padding=padding + MAX_BYTES - len(data))
    assert len(data) == 52_428_800
    assert isinstance(check_pdf(_write(tmp_path / "at-limit.pdf", data)), GateAccepted)
    above = tmp_path / "above-limit.pdf"
    with above.open("wb") as stream:
        stream.write(b"%PDF-1.7\ninvalid")
        stream.truncate(52_428_801)
    result = check_pdf(above)
    assert isinstance(result, PdfRejected)
    assert (result.error_code, result.file_size, result.limit, result.page_count) == (
        "too_large",
        52_428_801,
        52_428_800,
        None,
    )


def test_page_limit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert isinstance(check_pdf(_write(tmp_path / "500.pdf", build([text_page(_LINES)] * 500))), GateAccepted)

    def unexpected_load(*args: object) -> None:
        pytest.fail("Page content loaded before the page count limit")

    path = _write(tmp_path / "501.pdf", build([Page()] * 501))
    with monkeypatch.context() as patch:
        patch.setattr(pypdfium2.PdfDocument, "get_page", unexpected_load)
        result = _read_pdf(path, False)
    assert isinstance(result, PdfRejected)
    assert (result.error_code, result.page_count, result.limit) == ("too_many_pages", 501, 500)


@pytest.mark.parametrize(
    "kind",
    ["empty", "html", "garbage", "truncated", "late-header", "zero", "password", "missing"],
)
def test_corrupt(tmp_path: Path, kind: str) -> None:
    valid = build([text_page(_LINES)])
    cases = {
        "empty": b"",
        "html": b"<!doctype html><title>Not PDF</title>",
        "garbage": b"%PDF-1.7\ninvalid",
        "truncated": valid[: len(valid) // 2],
        "late-header": b" " * 1024 + valid,
        "zero": build([]),
        "password": build([text_page(_LINES)], user_password="fixture"),
    }
    path = tmp_path / "bad.pdf"
    if kind != "missing":
        _write(path, cases[kind])
    result = check_pdf(path)
    assert isinstance(result, PdfRejected) and result.error_code == "corrupt"


def _hang(connection: Connection, path: Path, extract: bool) -> None:
    time.sleep(600)


def _die(connection: Connection, path: Path, extract: bool) -> None:
    os._exit(3)


def test_gate_never_hangs(tmp_path: Path) -> None:
    path = tmp_path / "any.pdf"
    start = time.monotonic()
    hung = _isolated(path, extract=False, timeout=0.3, worker=_hang)
    assert isinstance(hung, PdfRejected) and hung.error_code == "corrupt" and "timed out" in hung.reason
    assert time.monotonic() - start < 10
    died = _isolated(path, extract=True, timeout=10, worker=_die)
    assert isinstance(died, PdfRejected) and died.error_code == "corrupt" and "exited" in died.reason


def test_error_codes_in_contract_enum() -> None:
    contract = Path(__file__).resolve().parents[3] / "docs/api-design/events/asyncapi.yaml"
    spec = yaml.safe_load(contract.read_text(encoding="utf-8"))
    event = spec["components"]["messages"]["referenceIndexingStatusChanged"]
    assert event["name"] == "reference.indexing_status_changed"
    payload = event["payload"]["allOf"][1]["properties"]["data"]["allOf"][1]["properties"]
    assert set(get_args(ErrorCode.__value__)) <= set(payload["errorCode"]["enum"])


@pytest.mark.parametrize(
    ("texts", "expected"),
    [
        (
            ["Intro", "References", "Entry", "Appendix A: Results", "Table"],
            ["body", "references", "references", "appendix", "appendix"],
        ),
        (["Intro", "Tài liệu tham khảo", "Mục"], ["body", "references", "references"]),
        (
            ["Intro", "Phụ lục B", "Extra", "Bibliography", "Entry"],
            ["body", "appendix", "appendix", "references", "references"],
        ),
        (["Intro", "[1] First", "[2] Second"], ["body", "references", "references"]),
        (["The references are in the appendix.", "[1] Alone"], ["body", "body"]),
    ],
)
def test_regions(texts: list[str], expected: list[str]) -> None:
    pages = tuple(PageText(i, text, (Paragraph(0, 0, len(text), text),)) for i, text in enumerate(texts, 1))
    actual = assign_regions(pages)
    assert [page.paragraphs[0].region for page in actual] == expected
    assert all(page.text[b.char_start : b.char_end] == b.text for page in actual for b in page.paragraphs)


@pytest.mark.parametrize("row_major", [False, True])
def test_two_column_order(tmp_path: Path, row_major: bool) -> None:
    left = [f"LEFT {i} uses a fixed column of words." for i in range(10)]
    right = [f"RIGHT {i} uses another column of words." for i in range(10)]
    page = _page(tmp_path / "columns.pdf", two_column_page(left, right, row_major=row_major, right_first=True))
    assert page.text == " ".join(left) + "\n\n" + " ".join(right)


def test_mixed_layout_keeps_abstract_and_columns_in_order(tmp_path: Path) -> None:
    abstract = [f"Abstract line {i} spans the full width of both body columns in this paper." for i in range(8)]
    left = [f"LEFT {i} has the opening argument." for i in range(10)]
    right = [f"RIGHT {i} continues the argument." for i in range(10)]
    # Metadata in a narrow sidebar and a wide abstract sit above a two-column body.
    sidebar = [Run(44, 740 - i * 12, f"Metadata line {i}") for i in range(7)]
    wide = [Run(180, 755 - i * 12, line) for i, line in enumerate(abstract)]
    body = [Run(180, 620 - i * 12, line) for i, line in enumerate(left)]
    body += [Run(380, 618 - i * 12, line) for i, line in enumerate(right)]
    page = _page(tmp_path / "mixed.pdf", Page(runs=[*wide, *sidebar, *body]))
    assert " ".join(abstract) in page.text
    assert " ".join(left) in page.text
    assert " ".join(right) in page.text
    assert page.text.index("LEFT 9") < page.text.index("RIGHT 0")


def test_repeated_lines_removed(tmp_path: Path) -> None:
    pages = [text_page([f"Page {i}: " + line for line in _LINES]) for i in range(4)]
    for i, page in enumerate(pages, 1):
        page.runs += [Run(290, 25, str(i))]
        if i <= 2:
            page.runs += [Run(72, 816, "Journal header"), Run(72, 44, "Journal footer")]
    result = extract_pdf(_write(tmp_path / "furniture.pdf", build(pages)))
    assert isinstance(result, PdfExtracted)
    for i, page in enumerate(result.pages):
        assert page.text == " ".join(f"Page {i}: {line}" for line in _LINES)


def test_hyphenation_joined(tmp_path: Path) -> None:
    path = _write(tmp_path / "hyphen.pdf", build([text_page([*_LINES, "A micro-", "scope is useful."])]))
    raw = check_pdf(path)
    assert isinstance(raw, GateAccepted)
    assert "\ufffe" in raw.raw_pages[0]
    result = extract_pdf(path)
    assert isinstance(result, PdfExtracted)
    assert "A microscope is useful." in result.pages[0].text
    assert "\ufffe" not in result.pages[0].text


def test_rotated_text_dropped(tmp_path: Path) -> None:
    page = text_page(_LINES)
    page.runs += [Run(20, 95, "arXiv margin", rotated=True), Run(120, 420, "axis label", rotated=True)]
    result = _page(tmp_path / "rotated.pdf", page)
    assert result.text == " ".join(_LINES)


def test_unmapped_characters_kept(tmp_path: Path) -> None:
    assert count_valid_chars("e\u0301 \ufffd\uf8ff\x01\u200d\u0378\ud800") == 1
    path = _write(
        tmp_path / "unicode.pdf",
        build([text_page([*_LINES, "Unicode markers: XYZ."])], unicode_map={88: 0xFFFD, 89: 0xE000, 90: 0x0001}),
    )
    raw = check_pdf(path)
    assert isinstance(raw, GateAccepted)
    assert "Unicode markers: \ufffd\ue000\x01." in raw.raw_pages[0]
    result = extract_pdf(path)
    assert isinstance(result, PdfExtracted)
    page = result.pages[0]
    assert "Unicode markers: \ufffd\ue000\x01." in page.text
    assert all(page.text[b.char_start : b.char_end] == b.text for b in page.paragraphs)


def test_extraction_failure_is_corrupt(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = _write(tmp_path / "bad-box.pdf", build([text_page(_LINES), text_page(_LINES)]))

    class FaultySecondPage:
        calls = 0

        def __call__(self, *args: object, **kwargs: object) -> None:
            self.calls += 1
            if self.calls == 2:
                raise pypdfium2.PdfiumError("Unable to read a character box")

    assert isinstance(check_pdf(path), GateAccepted)
    monkeypatch.setattr(pypdfium2.PdfPage, "get_bbox", FaultySecondPage())
    result = _read_pdf(path, True)
    assert isinstance(result, PdfRejected)
    assert result.error_code == "corrupt"
    assert result.reason == "Unable to read a character box"
    assert {field.name for field in fields(result)}.isdisjoint({"pages", "raw_pages", "chunks"})


@pytest.mark.parametrize(
    ("relative_path", "expected"),
    [(f"{sample}.pdf", "ok") for sample in _ORIGINAL]
    + [(f"derived/{sample}.pdf", status) for status, samples in _DERIVED.items() for sample in samples],
)
def test_spk05_samples(relative_path: str, expected: str) -> None:
    root = os.environ.get("SPK05_DATA")
    if not root or not (path := Path(root) / relative_path).is_file():
        pytest.skip("SPK-05 sample unavailable in SPK05_DATA")
    result = process_pdf(path, _SAMPLE_ID)
    if expected != "ok":
        assert isinstance(result, PdfRejected) and result.error_code == expected, result
        return
    assert isinstance(result, ProcessedPdf), result
    assert result.chunks
    for chunk in result.chunks:
        page = result.pages[chunk.page - 1]
        assert page.text[chunk.char_start : chunk.char_end] == chunk.text
