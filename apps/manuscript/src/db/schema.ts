// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { PublicApi } from '@sires/contracts';
import { sql } from 'drizzle-orm';
import { bigint, customType, integer, jsonb, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const app = pgSchema('app');
const replica = pgSchema('replica');
type Schemas = PublicApi.components['schemas'];
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const date = (name: string) => timestamp(name, { withTimezone: true });
const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`app.uuid_v7()`);
const scope = () => ({
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
});
const created = () => ({
  createdAt: date('created_at').notNull().defaultNow(),
  createdBy: jsonb('created_by').$type<Schemas['ActorRef']>().notNull(),
});
const version = () => ({
  updatedAt: date('updated_at'),
  updatedBy: jsonb('updated_by').$type<Schemas['ActorRef']>(),
  rowVersion: integer('row_version').notNull().default(1),
});

export const manuscripts = app.table('manuscript', {
  id: id(),
  ...scope(),
  initMode: text('init_mode', { enum: ['Default', 'Blank'] }).notNull(),
  mainFile: text('main_file').notNull().default('main.tex'),
  compiler: text('compiler', { enum: ['pdflatex', 'xelatex', 'lualatex'] })
    .notNull()
    .default('pdflatex'),
  bibliographyTool: text('bibliography_tool', { enum: ['bibtex'] })
    .notNull()
    .default('bibtex'),
  bibliographyStyle: text('bibliography_style').notNull().default('plainnat'),
  currentRevisionId: uuid('current_revision_id').notNull(),
  ...created(),
  ...version(),
});

export const manuscriptFiles = app.table('manuscript_file', {
  id: id(),
  ...scope(),
  manuscriptId: uuid('manuscript_id').notNull(),
  path: text('path').notNull(),
  fileType: text('file_type', { enum: ['tex', 'bib', 'figure', 'other'] }).notNull(),
  contentRef: text('content_ref').notNull(),
  contentHash: bytea('content_hash').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  status: text('status', { enum: ['Active', 'Deleted'] })
    .notNull()
    .default('Active'),
  deletedAt: date('deleted_at'),
  ...created(),
  ...version(),
});

export const manuscriptRevisions = app.table('manuscript_revision', {
  id: id(),
  ...scope(),
  manuscriptId: uuid('manuscript_id').notNull(),
  revisionNumber: integer('revision_number').notNull(),
  parentRevisionId: uuid('parent_revision_id'),
  changes: jsonb('changes').$type<Schemas['FileChange'][]>().notNull(),
  tree: jsonb('tree').$type<Record<string, string>>().notNull(),
  source: text('source', { enum: ['direct_edit', 'change_proposal', 'init', 'manual_submission'] }).notNull(),
  changeProposalId: uuid('change_proposal_id'),
  taskId: uuid('task_id'),
  artifactVersionIds: uuid('artifact_version_ids')
    .array()
    .notNull()
    .default(sql`'{}'`),
  ...created(),
  message: text('message'),
});

export const projectState = replica.table('project_state', {
  projectId: uuid('project_id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  status: text('status', { enum: ['Active', 'Archived'] }).notNull(),
  deletedAt: date('deleted_at'),
  purgeAfter: date('purge_after'),
  sourceVersion: bigint('source_version', { mode: 'bigint' }).notNull(),
  syncedAt: date('synced_at').notNull().defaultNow(),
});

export const bibliographyEntries = app.table('bibliography_entry', {
  ...scope(),
  manuscriptId: uuid('manuscript_id').notNull(),
  bibtexKey: text('bibtex_key').notNull(),
  referenceId: uuid('reference_id').notNull(),
});

export const referenceState = replica.table('reference_state', {
  referenceId: uuid('reference_id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  approvalStatus: text('approval_status').notNull(),
});
