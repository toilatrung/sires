// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { AuditEvent } from '@sires/platform';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { auditEvent } from '../db/schema';

export type AuditEventCategory = NonNullable<AuditEvent['category']>;

/** Bảng action → category (OQ-124). Mỗi khóa — mã apr, hoặc (action, loại actor) — thuộc đúng một nhóm. */
export interface AuditCategoryTable {
  /** Xét trước `actions`. */
  readonly apr: Readonly<Partial<Record<NonNullable<AuditEvent['apr']>, AuditEventCategory>>>;
  /** Mục có `actorType` chỉ khớp loại actor đó và xét trước mục chung của cùng action. */
  readonly actions: ReadonlyArray<{
    readonly action: string;
    readonly actorType?: AuditEvent['actor']['type'];
    readonly category: AuditEventCategory;
  }>;
}

export const AUDIT_CATEGORY_TABLE = Symbol('audit.category.table');

/**
 * Bảng thật: OQ-124 (PO duyệt 05/12/2026, PC-08 00045.C2), chỉ gồm `action` đã có tên ở nguồn. Nhóm `decision`, `change`
 * chưa có mục nào vì chưa service nào đặt tên `action` tương ứng; action không có ở đây thì không có nhóm.
 */
export const auditCategoryTable: AuditCategoryTable = {
  // APR-10 không có trong bảng PO duyệt: xếp theo action.
  apr: {
    'APR-01': 'approval', 'APR-02': 'approval', 'APR-03': 'approval', 'APR-04': 'approval', 'APR-05': 'approval',
    'APR-06': 'approval', 'APR-07': 'approval', 'APR-08': 'approval', 'APR-09': 'approval',
  },
  actions: [
    // "Hành động agent bị từ chối" (PID-00052 S02, S07).
    { action: 'evidence.cross_account_denied', actorType: 'agent', category: 'agent_event' },
  ],
};

/**
 * Nhóm của dòng app.audit_event theo bảng, NULL khi không khớp. Một biểu thức dùng cho cả trả và lọc, nên hai nơi luôn
 * cho cùng kết quả; tính khi đọc, không lưu cột, nên sửa bảng áp cho cả sự kiện cũ.
 */
export function categoryExpression(table: AuditCategoryTable): SQL<AuditEventCategory | null> {
  const actions = [...table.actions].sort((a, b) => Number(b.actorType !== undefined) - Number(a.actorType !== undefined));
  const branches = [
    ...Object.entries(table.apr).map(([apr, category]) => sql`WHEN ${auditEvent.apr} = ${apr} THEN ${category}`),
    ...actions.map(({ action, actorType, category }) => sql`WHEN ${and(
      eq(auditEvent.action, action),
      actorType ? eq(auditEvent.actorType, actorType) : undefined,
    )} THEN ${category}`),
  ];
  return branches.length === 0 ? sql`NULL::text` : sql`(CASE ${sql.join(branches, sql` `)} END)::text`;
}
