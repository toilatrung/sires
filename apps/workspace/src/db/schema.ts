// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Schema Drizzle TypeScript (pgTable) của workspace, chỉ để truy vấn (PID-00044 S01): tên cột, kiểu, NOT NULL và mặc định
// theo docs/database/ddl/workspace.sql. Cấu trúc database do migration SQL trong migrations/ quyết định, không do file
// này; không sinh migration từ đây (kiến trúc 6.10). Ràng buộc, index, trigger, RLS xem DDL.

import type { PublicApi } from '@sires/contracts';
import { sql } from 'drizzle-orm';
import { bigint, customType, integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { PendingActionStatus, ResearchProjectStatus } from '../domain/state-machines';

type Schemas = PublicApi.components['schemas'];
type ActorRef = Schemas['ActorRef'];

const app = pgSchema('app');
const replica = pgSchema('replica');
const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

export const researchProject = app.table('research_project', {
  id: uuid('id').primaryKey().default(sql`app.uuid_v7()`),
  accountId: uuid('account_id').notNull(),
  name: text('name').notNull(),
  shortDescription: text('short_description'),
  status: text('status').$type<ResearchProjectStatus>().notNull().default('Active'),
  currentContextVersionId: uuid('current_context_version_id').notNull(),
  agentResponseLanguage: text('agent_response_language').$type<Schemas['Language']>(),
  lastActivityAt: timestamptz('last_activity_at').notNull().defaultNow(),
  archivedAt: timestamptz('archived_at'),
  deletedAt: timestamptz('deleted_at'),
  purgeAfter: timestamptz('purge_after'),
  statusBeforeDeletion: text('status_before_deletion').$type<ResearchProjectStatus>(),
  /** Trigger research_project_tsv ghi; ứng dụng không ghi. */
  searchTsv: tsvector('search_tsv'),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  createdBy: jsonb('created_by').$type<ActorRef>().notNull(),
  /** Trigger research_project_row_version ghi updated_at và tăng row_version. */
  updatedAt: timestamptz('updated_at'),
  updatedBy: jsonb('updated_by').$type<ActorRef>(),
  rowVersion: integer('row_version').notNull().default(1),
});

export const researchContextVersion = app.table('research_context_version', {
  id: uuid('id').primaryKey().default(sql`app.uuid_v7()`),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  versionNumber: integer('version_number').notNull(),
  researchQuestion: text('research_question').notNull(),
  objectives: jsonb('objectives').$type<string[]>().notNull().default([]),
  domain: text('domain'),
  keywords: text('keywords').array().notNull().default([]),
  scope: text('scope'),
  constraints: jsonb('constraints').$type<string[]>().notNull().default([]),
  outputType: text('output_type').$type<NonNullable<Schemas['ResearchContextInput']['outputType']>>(),
  manuscriptLanguage: text('manuscript_language').$type<Schemas['Language']>(),
  citationStyle: text('citation_style'),
  sourceMessageId: uuid('source_message_id'),
  confirmedBy: jsonb('confirmed_by').$type<ActorRef>().notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  createdBy: jsonb('created_by').$type<ActorRef>().notNull(),
});

export const conversation = app.table('conversation', {
  id: uuid('id').primaryKey().default(sql`app.uuid_v7()`),
  accountId: uuid('account_id').notNull(),
  scope: text('scope').$type<'global' | 'project'>().notNull(),
  projectId: uuid('project_id'),
  title: text('title'),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  createdBy: jsonb('created_by').$type<ActorRef>().notNull(),
  updatedAt: timestamptz('updated_at'),
  updatedBy: jsonb('updated_by').$type<ActorRef>(),
  rowVersion: integer('row_version').notNull().default(1),
});

/** Chỉ các cột để đếm Pending Action Open của project (H2); PID-00064 khai phần còn lại. */
export const pendingAction = app.table('pending_action', {
  id: uuid('id').primaryKey().default(sql`app.uuid_v7()`),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id'),
  status: text('status').$type<PendingActionStatus>().notNull().default('Open'),
});

/** Bản sao trạng thái workflow của orchestration (S07); chỉ consumer ghi, bằng applyReplica. */
export const workflowState = replica.table('workflow_state', {
  workflowId: uuid('workflow_id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  status: text('status').notNull(),
  sourceVersion: bigint('source_version', { mode: 'number' }).notNull(),
  syncedAt: timestamptz('synced_at').notNull().defaultNow(),
});
