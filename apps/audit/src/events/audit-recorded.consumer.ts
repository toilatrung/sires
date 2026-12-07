// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { AUDIT_RECORDED, EventConsumer, type EventConsumerOptions, type EventHandler } from '@sires/platform';
import { auditEvent } from '../db/schema';
import { sqlState } from '../db/migrate';
import { toAuditEventRow } from './audit-recorded';

/** Ghi mỗi Audit Event đúng một dòng, chỉ ghi thêm: trùng id thì giữ bản đầu (EC01, EC02). */
export const auditRecordedHandler: EventHandler = {
  routingKeys: [AUDIT_RECORDED],
  async handle(event, tx) {
    const row = toAuditEventRow(event);
    try {
      await tx.insert(auditEvent).values(row).onConflictDoNothing({ target: auditEvent.id });
    } catch (error) {
      // Lỗi của Drizzle mang câu lệnh và tham số (summary): không chuyển tiếp, kể cả qua `cause` (EC09).
      throw new Error(`audit.recorded: ghi app.audit_event lỗi, SQLSTATE ${sqlState(error) ?? 'không có'}`);
    }
  },
};

/** Consumer của queue `audit.events`, chỉ bind `audit.recorded` (EC12); `db` nối bằng vai trò _system. */
export function createAuditConsumer(options: Omit<EventConsumerOptions, 'service' | 'handlers'>): EventConsumer {
  return new EventConsumer({ ...options, service: 'audit', handlers: [auditRecordedHandler] });
}
