-- SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
-- Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

-- Provider và model của Agent Run tạo Audit Event (DBQ-21, PC-09 B5; PID-00045 S01). Khớp docs/database/ddl/audit.sql.
ALTER TABLE app.audit_event
  ADD COLUMN provider text CHECK (provider IN ('anthropic','openai','google')),
  ADD COLUMN model text,
  ADD CONSTRAINT audit_event_provider_model_ck CHECK ((provider IS NULL) = (model IS NULL));
