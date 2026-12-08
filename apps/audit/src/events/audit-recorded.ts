// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { eventEnvelopeSchema, isUuid, type AuditEvent, type EventEnvelope } from '@sires/platform';
import { z } from 'zod';
import type { auditEvent } from '../db/schema';
import { instant } from './audit-events.query';

/** Giới hạn của DDL: CHECK (length(summary) <= 2000), đếm theo code point. */
export const SUMMARY_MAX_LENGTH = 2000;

const id = z.string().refine(isUuid);
// Giá trị hợp đồng cho phép mà PostgreSQL từ chối bị chặn ở đây để log nêu được tên trường.
const text = z.string().refine((value) => !value.includes('\0'));
/** Trường trong jsonb: PostgreSQL từ chối cả surrogate lẻ. */
const jsonText = text.refine((value) => !/\p{Surrogate}/u.test(value));
/** Độ lệch múi giờ dưới 16 giờ như timestamptz; lưu dạng UTC, năm 0001–9999, cùng khoảng mà from, to và cursor nhận. */
const at = z.string().refine((value) => !/[+-](1[6-9]|2\d):?\d\d$/.test(value)).pipe(instant);

/**
 * `data` của audit.recorded theo AuditEvent của hợp đồng. z.object bỏ trường không khai báo, gồm `category` (audit tự
 * gán khi đọc, EC07). `actor` dùng đúng luật ActorRef của platform, lấy từ schema của vỏ. `summary` không giới hạn ở
 * đây vì phần vượt được cắt, không bỏ sự kiện (EC08).
 */
const auditEventSchema = z.object({
  id,
  accountId: id,
  projectId: id.optional(),
  actor: eventEnvelopeSchema.shape.actor.unwrap().refine(({ component }) => jsonText.optional().safeParse(component).success, { path: ['component'] }),
  action: text.min(1),
  objectType: text.min(1),
  objectId: id,
  objectVersion: z.int32().optional(),
  fromState: text.optional(),
  toState: text.optional(),
  apr: z.enum(['APR-01', 'APR-02', 'APR-03', 'APR-04', 'APR-05', 'APR-06', 'APR-07', 'APR-08', 'APR-09', 'APR-10']).optional(),
  provider: z.enum(['anthropic', 'openai', 'google']).optional(),
  model: text.min(1).optional(),
  summary: text.optional(),
  correlationId: text.optional(),
  at,
}).refine((data) => (data.provider === undefined) === (data.model === undefined), { path: ['model'] }) satisfies z.ZodType<AuditEvent>;

/** Sự kiện không được lưu. Thông báo chỉ có tên trường: platform ghi lỗi của handler ra log (EC09, NFR-OBS-002). */
export class AuditEventRejectedError extends Error {
  override readonly name = 'AuditEventRejectedError';
}

/** Kiểm `data` (EC04, EC06) và đổi thành dòng app.audit_event. */
export function toAuditEventRow(event: EventEnvelope): typeof auditEvent.$inferInsert {
  const parsed = auditEventSchema.safeParse(event.data);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.') || 'data'))];
    throw new AuditEventRejectedError(`audit.recorded: data sai AuditEvent ở ${fields.join(', ')}`);
  }
  const data = parsed.data;
  for (const field of ['id', 'accountId', 'projectId'] as const) {
    if (data[field]?.toLowerCase() !== event[field]?.toLowerCase()) {
      throw new AuditEventRejectedError(`audit.recorded: data.${field} không khớp vỏ sự kiện`);
    }
  }
  return { ...data, summary: truncate(data.summary), sourceService: event.producer };
}

function truncate(summary: string | undefined): string | undefined {
  // Số code point không vượt số đơn vị UTF-16, nên chuỗi ngắn không cần tách.
  if (summary === undefined || summary.length <= SUMMARY_MAX_LENGTH) return summary;
  return Array.from(summary).slice(0, SUMMARY_MAX_LENGTH).join('');
}
