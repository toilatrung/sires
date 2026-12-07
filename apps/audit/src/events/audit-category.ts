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

/** Bảng thật; điền theo OQ-124 ở S05. */
export const auditCategoryTable: AuditCategoryTable = { apr: {}, actions: [] };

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
