-- SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
-- Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

-- Bản sao trạng thái workflow (PID-00044 S07; DBQ-17 mục 1, PC-09 B2). Bảng và index chép nguyên từ
-- docs/database/ddl/workspace.sql; RLS và quyền viết riêng cho bảng này, cùng kết quả với app.enable_tenant_rls() và
-- app.grant_standard('workspace') của DDL, để không tạo lại policy và không cấp lại quyền của các bảng đang có.
CREATE TABLE replica.workflow_state (
  workflow_id     uuid PRIMARY KEY,
  account_id      uuid NOT NULL,
  project_id      uuid NOT NULL,
  status          text NOT NULL,
  source_version  bigint NOT NULL,     -- aggregate.version của sự kiện (DBQ-04); bản cũ đến sau bị bỏ
  synced_at       timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX workflow_state_active_idx ON replica.workflow_state (account_id, project_id)
  WHERE status IN ('Created','Running','Waiting for User','Paused','Interrupted');
--> statement-breakpoint
ALTER TABLE replica.workflow_state ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE replica.workflow_state FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON replica.workflow_state USING (account_id = app.current_account_id())
  WITH CHECK (account_id = app.current_account_id());
--> statement-breakpoint
GRANT SELECT ON replica.workflow_state TO sires_workspace_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON replica.workflow_state TO sires_workspace_system;
--> statement-breakpoint
GRANT SELECT, DELETE ON replica.workflow_state TO sires_workspace_purge;
