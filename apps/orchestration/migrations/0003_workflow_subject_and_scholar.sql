-- SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
-- Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

ALTER TABLE app.workflow
  ADD COLUMN subject_type text,
  ADD COLUMN subject_id uuid,
  ADD COLUMN scholar_search_limit smallint,
  ADD COLUMN scholar_search_used smallint,
  ADD COLUMN scholar_limit_reached jsonb;
--> statement-breakpoint
UPDATE app.workflow
SET scholar_search_limit = 20, scholar_search_used = 0
WHERE type = 'discovery';
--> statement-breakpoint
ALTER TABLE app.workflow
  ADD CONSTRAINT workflow_subject_type_check CHECK (subject_type IN ('claim', 'artifact')),
  ADD CONSTRAINT workflow_subject_pair_ck CHECK ((subject_type IS NULL) = (subject_id IS NULL)),
  ADD CONSTRAINT workflow_scholar_search_limit_check CHECK (scholar_search_limit BETWEEN 0 AND 20),
  ADD CONSTRAINT workflow_scholar_search_used_check CHECK (scholar_search_used >= 0),
  ADD CONSTRAINT workflow_scholar_discovery_ck
    CHECK ((type = 'discovery') = (scholar_search_limit IS NOT NULL AND scholar_search_used IS NOT NULL));
--> statement-breakpoint
CREATE INDEX workflow_subject_idx ON app.workflow (account_id, subject_type, subject_id) WHERE subject_id IS NOT NULL;
