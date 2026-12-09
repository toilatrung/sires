-- SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
-- Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

ALTER TABLE app.manuscript_revision
  DROP CONSTRAINT manuscript_revision_source_check,
  ADD CONSTRAINT manuscript_revision_source_check
    CHECK (source IN ('direct_edit','change_proposal','init','manual_submission')),
  ADD CONSTRAINT manuscript_revision_manual_ck
    CHECK (source <> 'manual_submission' OR task_id IS NOT NULL);
