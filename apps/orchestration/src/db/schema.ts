// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { sql } from 'drizzle-orm';
import { boolean, integer, jsonb, pgSchema, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const app = pgSchema('app');

export const workflows = app.table('workflow', {
  id: uuid('id')
    .primaryKey()
    .default(sql`app.uuid_v7()`),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  type: text('type').notNull(),
  taskId: uuid('task_id'),
  planVersionId: uuid('plan_version_id'),
  triggeredBy: jsonb('triggered_by').notNull(),
  status: text('status').notNull().default('Created'),
  currentStepId: uuid('current_step_id'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  lastError: jsonb('last_error'),
  lastCheckpointId: uuid('last_checkpoint_id'),
  idempotencyKey: text('idempotency_key').notNull(),
  heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
  leaseOwner: text('lease_owner'),
  pauseRequested: boolean('pause_requested').notNull().default(false),
  planNextCount: smallint('plan_next_count').notNull().default(0),
  stepCount: smallint('step_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: jsonb('created_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
  updatedBy: jsonb('updated_by'),
  rowVersion: integer('row_version').notNull().default(1),
  subjectType: text('subject_type'),
  subjectId: uuid('subject_id'),
  scholarSearchLimit: smallint('scholar_search_limit'),
  scholarSearchUsed: smallint('scholar_search_used'),
  scholarLimitReached: jsonb('scholar_limit_reached'),
});

export const workflowSteps = app.table('workflow_step', {
  id: uuid('id')
    .primaryKey()
    .default(sql`app.uuid_v7()`),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  workflowId: uuid('workflow_id').notNull(),
  order: integer('order').notNull(),
  kind: text('kind').notNull().default('agent_run'),
  description: text('description').notNull(),
  assignedAgent: text('assigned_agent'),
  status: text('status').notNull().default('Pending'),
  dependsOn: uuid('depends_on')
    .array()
    .notNull()
    .default(sql`'{}'`),
  writeSet: text('write_set')
    .array()
    .notNull()
    .default(sql`'{}'`),
  inputRefs: jsonb('input_refs')
    .notNull()
    .default(sql`'[]'`),
  outputRefs: jsonb('output_refs')
    .notNull()
    .default(sql`'[]'`),
  openPromptId: uuid('open_prompt_id'),
  currentAgentRunId: uuid('current_agent_run_id'),
  attemptCount: smallint('attempt_count').notNull().default(0),
  awaitingSlotSince: timestamp('awaiting_slot_since', { withTimezone: true }),
  deliberationSkipped: boolean('deliberation_skipped').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: jsonb('created_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
  updatedBy: jsonb('updated_by'),
  rowVersion: integer('row_version').notNull().default(1),
});
