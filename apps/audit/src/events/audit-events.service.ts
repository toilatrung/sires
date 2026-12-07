// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable } from '@nestjs/common';
import type { AuditEvent } from '@sires/platform';
import { and, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { AuditDatabase } from '../db/database.module';
import { auditEvent } from '../db/schema';
import { encodeCursor, type AuditEventQuery } from './audit-events.query';

export interface AuditEventPage {
  items: AuditEvent[];
  nextCursor: string | null;
}

/** Chỉ cột của AuditEvent: source_service, received_at không ra API. */
const columns = {
  id: auditEvent.id,
  accountId: auditEvent.accountId,
  projectId: auditEvent.projectId,
  actor: auditEvent.actor,
  action: auditEvent.action,
  objectType: auditEvent.objectType,
  objectId: auditEvent.objectId,
  objectVersion: auditEvent.objectVersion,
  fromState: auditEvent.fromState,
  toState: auditEvent.toState,
  apr: auditEvent.apr,
  provider: auditEvent.provider,
  model: auditEvent.model,
  summary: auditEvent.summary,
  correlationId: auditEvent.correlationId,
  at: sql<string>`to_char(${auditEvent.at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};

/** Đọc Audit Event bằng vai trò _app: RLS giới hạn trong tài khoản của token. */
@Injectable()
export class AuditEventsService {
  constructor(@Inject(AuditDatabase) private readonly db: AuditDatabase) {}

  /** `projectId` null: chỉ Audit Event cấp tài khoản (H2). Project lạ cho trang rỗng (H3). */
  async list(accountId: string, projectId: string | null, query: AuditEventQuery): Promise<AuditEventPage> {
    const { cursor } = query;
    const rows = await this.db.forAccount(accountId, (tx) => tx.select(columns).from(auditEvent).where(and(
      eq(auditEvent.accountId, accountId),
      projectId === null ? isNull(auditEvent.projectId) : eq(auditEvent.projectId, projectId),
      query.objectType === undefined ? undefined : eq(auditEvent.objectType, query.objectType),
      query.objectId ? eq(auditEvent.objectId, query.objectId) : undefined,
      query.actorType ? eq(auditEvent.actorType, query.actorType) : undefined,
      query.from ? gte(auditEvent.at, query.from) : undefined,
      query.to ? lt(auditEvent.at, query.to) : undefined,
      cursor && sql`(${auditEvent.at}, ${auditEvent.id}) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`,
    )).orderBy(desc(auditEvent.at), desc(auditEvent.id)).limit(query.limit + 1));
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    return { items: items.map(toAuditEvent), nextCursor: last && rows.length > query.limit ? encodeCursor(last) : null };
  }
}

type Row = { [K in keyof AuditEvent]?: AuditEvent[K] | null };

/** Chỉ trường của hợp đồng; trường tùy chọn không có giá trị thì bỏ. */
function toAuditEvent(row: Row & { at: string }): AuditEvent {
  // Nguồn ghi mili giây: trả lại đúng dạng đó khi phần micro giây bằng 0.
  const event = { ...row, at: row.at.replace(/000Z$/, 'Z') };
  return Object.fromEntries(Object.entries(event).filter(([, value]) => value !== null)) as AuditEvent;
}
