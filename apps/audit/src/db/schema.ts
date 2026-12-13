// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { sql } from 'drizzle-orm';
import { integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { AuditEvent } from '@sires/platform';

/**
 * `app.audit_event` (docs/database/ddl/audit.sql), chỉ để truy vấn: migration là SQL viết tay, không sinh từ file này.
 * `at` ở dạng chuỗi để giữ micro giây của PostgreSQL (Date chỉ có mili giây).
 */
export const auditEvent = pgSchema('app').table('audit_event', {
  id: uuid('id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id'),
  sourceService: text('source_service').notNull(),
  actor: jsonb('actor').$type<AuditEvent['actor']>().notNull(),
  actorType: text('actor_type').generatedAlwaysAs(sql`actor->>'type'`),
  action: text('action').notNull(),
  objectType: text('object_type').notNull(),
  objectId: uuid('object_id').notNull(),
  objectVersion: integer('object_version'),
  fromState: text('from_state'),
  toState: text('to_state'),
  apr: text('apr').$type<NonNullable<AuditEvent['apr']>>(),
  summary: text('summary'),
  correlationId: text('correlation_id'),
  at: timestamp('at', { withTimezone: true, mode: 'string' }).notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  provider: text('provider').$type<NonNullable<AuditEvent['provider']>>(),
  model: text('model'),
});
