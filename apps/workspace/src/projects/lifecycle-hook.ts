// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Điểm gọi nội bộ khi vòng đời project đổi (PID-00044 S03, H3). PID-00064 gắn việc chuyển Pending Action Open sang Expired;
// chưa có bản hiện thực thì không gọi gì.

import type { TenantTransaction } from '@sires/platform';
import type { ProjectChange } from './project-events';
import type { ProjectRow } from './project-view';

export interface ProjectLifecycleHook {
  /** Chạy trong giao dịch của lệnh, sau khi dòng project đã đổi; ném lỗi thì cả lệnh rollback. */
  onLifecycleChanged(tx: TenantTransaction, project: ProjectRow, change: Exclude<ProjectChange, 'created'>): Promise<void>;
}

/** Token DI của {@link ProjectLifecycleHook}. */
export const PROJECT_LIFECYCLE_HOOK = Symbol('workspace.projectLifecycleHook');
