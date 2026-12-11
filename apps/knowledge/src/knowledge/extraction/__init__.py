# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""PID-00051 PDF gate, page extraction and region detection using pypdfium2."""

from .gate import EXTRACTOR_VERSION, GateAccepted, PdfRejected, check_pdf, extract_pdf
from .models import PageText, Paragraph, PdfExtracted, Region

__all__ = [
    "EXTRACTOR_VERSION",
    "GateAccepted",
    "PageText",
    "Paragraph",
    "PdfExtracted",
    "PdfRejected",
    "Region",
    "check_pdf",
    "extract_pdf",
]
