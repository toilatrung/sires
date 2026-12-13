// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { AUDIT_RECORDED, EventConsumer, type EventConsumerOptions, type EventHandler } from '@sires/platform';
import { auditEvent } from '../db/schema';
import { toAuditEventRow } from './audit-recorded';

/** `code` (SQLSTATE) và `severity` của lỗi do PostgreSQL trả, Drizzle bọc trong `cause`; lỗi mạng không có severity. */
function postgresError(error: unknown): { code: string; severity: string } | undefined {
  let current = error;
  for (let depth = 0; current instanceof Error && depth < 5; depth++) {
    const { code, severity } = current as { code?: unknown; severity?: unknown };
    if (typeof code === 'string' && typeof severity === 'string') return { code, severity };
    current = current.cause;
  }
  return undefined;
}

/** Ghi mỗi Audit Event đúng một dòng, chỉ ghi thêm: trùng id thì giữ bản đầu (EC01, EC02). */
export const auditRecordedHandler: EventHandler = {
  routingKeys: [AUDIT_RECORDED],
  async handle(event, tx) {
    const row = toAuditEventRow(event);
    try {
      await tx.insert(auditEvent).values(row).onConflictDoNothing({ target: auditEvent.id });
    } catch (error) {
      // Lỗi của Drizzle mang câu lệnh và tham số (summary): không chuyển tiếp, kể cả qua `cause` (EC09).
      // Chỉ chép code và severity, để EventConsumer nhận ra giao dịch tranh chấp (40001, 40P01).
      const postgres = postgresError(error);
      throw Object.assign(new Error(`audit.recorded: ghi app.audit_event lỗi, SQLSTATE ${postgres?.code ?? 'không có'}`), postgres);
    }
  },
};

/** Consumer của queue `audit.events`, chỉ bind `audit.recorded` (EC12); `db` nối bằng vai trò _system. */
export function createAuditConsumer(options: Omit<EventConsumerOptions, 'service' | 'handlers'>): EventConsumer {
  return new EventConsumer({ ...options, service: 'audit', handlers: [auditRecordedHandler] });
}
