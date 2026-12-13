// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** Vị trí trong thứ tự `at` giảm dần, `id` giảm dần: mục cuối của trang trước. */
export interface AuditEventPosition {
  /** UTC, sáu chữ số thập phân: mili giây của Date làm sót hay lặp mục ở biên trang. */
  readonly at: string;
  readonly id: string;
}

/** date-time của hợp đồng → UTC, micro giây: PostgreSQL không nhận mọi độ lệch múi giờ mà date-time cho phép. */
export const instant = z.iso.datetime({ offset: true }).transform((value, ctx) => {
  const micros = (/\.(\d+)/.exec(value)?.[1] ?? '').padEnd(6, '0').slice(0, 6);
  const utc = `${new Date(value).toISOString().slice(0, -4)}${micros}Z`;
  if (!/^\d{4}-/.test(utc) || utc.startsWith('0000')) {
    ctx.addIssue({ code: 'custom', message: 'năm ngoài 0001–9999' });
    return z.NEVER;
  }
  return utc;
});

const positionSchema = z.tuple([instant, z.guid()]);

export function encodeCursor(position: AuditEventPosition): string {
  return Buffer.from(JSON.stringify([position.at, position.id])).toString('base64url');
}

const cursor = z.string().transform((value, ctx): AuditEventPosition => {
  let decoded: unknown;
  try { decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')); } catch { decoded = undefined; }
  const parsed = positionSchema.safeParse(decoded);
  if (!parsed.success) {
    ctx.addIssue({ code: 'custom', message: 'không phải nextCursor của trang trước' });
    return z.NEVER;
  }
  return { at: parsed.data[0], id: parsed.data[1] };
});

/** Tham số chung của listProjectAuditEvents và listAccountAuditEvents (parameters.yaml, path 14). */
export const auditEventQuerySchema = z.object({
  // PostgreSQL không có ký tự NUL trong text.
  objectType: z.string().refine((value) => !value.includes('\0')).optional(),
  objectId: z.guid().optional(),
  actorType: z.enum(['researcher', 'agent', 'system']).optional(),
  /** style: form, explode: false → `approval,change`. */
  category: z.string().transform((value) => value.split(',')).pipe(z.array(z.enum(['approval', 'change', 'decision', 'agent_event']))).optional(),
  from: instant.optional(),
  to: instant.optional(),
  limit: z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.int().min(1).max(200)).default(50),
  cursor: cursor.optional(),
}).refine(({ from, to }) => !from || !to || from < to, { path: ['from'], message: 'from phải trước to' });

export type AuditEventQuery = z.output<typeof auditEventQuerySchema>;

export class AuditEventQueryDto extends createZodDto(auditEventQuerySchema) {}
export class ProjectParamsDto extends createZodDto(z.object({ projectId: z.guid() })) {}
