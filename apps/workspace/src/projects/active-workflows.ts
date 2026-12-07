// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Cổng kiểm Workflow hoạt động của project (PID-00044 S01; PROJ-CRUD-003 Preconditions). Workspace không gọi orchestration
// (H1): bản hiện thực đọc bản sao trạng thái workflow ở S07; test của S02, S03 dùng bản giả.

import type { TenantTransaction } from '@sires/platform';

/** Trạng thái Workflow được coi là đang hoạt động: còn ít nhất một thì không lưu trữ, không xóa project. */
export const ACTIVE_WORKFLOW_STATUSES = ['Created', 'Running', 'Waiting for User', 'Paused', 'Interrupted'] as const;

export interface ActiveWorkflows {
  /** Số Workflow hoạt động của project, đọc trong giao dịch `_app` của tài khoản sở hữu. */
  count(tx: TenantTransaction, projectId: string): Promise<number>;
}

/** Token DI của {@link ActiveWorkflows}. */
export const ACTIVE_WORKFLOWS = Symbol('workspace.activeWorkflows');
