// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { sql } from 'drizzle-orm';
import { bigint, boolean, integer, jsonb, pgSchema, primaryKey, real, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const app = pgSchema('app');
const replica = pgSchema('replica');

function timestampColumn(name: string) {
  return timestamp(name, { withTimezone: true });
}

export interface EvidenceLocation {
  page: number;
  paragraph?: number;
  charStart?: number;
  charEnd?: number;
}

export type EvidenceStatus = 'Active' | 'Excluded' | 'Stale';

export const evidence = app.table('evidence', {
  id: uuid('id').primaryKey().default(sql`app.uuid_v7()`),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  referenceId: uuid('reference_id').notNull(),
  chunkId: uuid('chunk_id').notNull(),
  quote: text('quote').notNull(),
  location: jsonb('location').$type<EvidenceLocation>().notNull(),
  retrievalQuery: text('retrieval_query'),
  taskId: uuid('task_id'),
  createdByAgentRunId: uuid('created_by_agent_run_id'),
  relevanceScore: real('relevance_score'),
  status: text('status').$type<EvidenceStatus>().notNull().default('Active'),
  statusReason: text('status_reason'),
  provenance: jsonb('provenance'),
  createdAt: timestampColumn('created_at').notNull().defaultNow(),
  createdBy: jsonb('created_by').notNull(),
  updatedAt: timestampColumn('updated_at'),
  updatedBy: jsonb('updated_by'),
  rowVersion: integer('row_version').notNull().default(1),
});

export const claim = app.table('claim', {
  id: uuid('id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  taskId: uuid('task_id'),
  artifactVersionId: uuid('artifact_version_id'),
  approvalStatus: text('approval_status', { enum: ['Draft', 'Accepted', 'Rejected'] }).notNull(),
  needsReview: boolean('needs_review').notNull().default(false),
  needsReviewReasons: jsonb('needs_review_reasons').$type<ClaimReviewReason[]>().notNull().default([]),
  rowVersion: integer('row_version').notNull().default(1),
});

export interface ClaimReviewReason {
  cause: 'reference_revoked' | 'evidence_stale' | 'evidence_excluded';
  sourceType: 'reference' | 'evidence';
  sourceId: string;
  at: string;
}

export const claimEvidenceLink = app.table('claim_evidence_link', {
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  claimId: uuid('claim_id').notNull(),
  evidenceId: uuid('evidence_id').notNull(),
  relation: text('relation', { enum: ['supports', 'contradicts', 'context'] }).notNull(),
  createdAt: timestampColumn('created_at').notNull().defaultNow(),
  createdBy: jsonb('created_by').notNull(),
}, (table) => [primaryKey({ columns: [table.claimId, table.evidenceId] })]);

export const provenanceInput = app.table('provenance_input', {
  accountId: uuid('account_id').notNull(),
  dependentType: text('dependent_type', { enum: ['artifact_version', 'claim', 'evidence'] }).notNull(),
  dependentId: uuid('dependent_id').notNull(),
  inputType: text('input_type').notNull(),
  inputId: uuid('input_id').notNull(),
  inputVersion: integer('input_version'),
}, (table) => [primaryKey({ columns: [table.dependentType, table.dependentId, table.inputType, table.inputId] })]);

export const artifact = app.table('artifact', {
  id: uuid('id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  title: text('title').notNull(),
});

export const artifactVersion = app.table('artifact_version', {
  id: uuid('id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  projectId: uuid('project_id').notNull(),
  artifactId: uuid('artifact_id').notNull(),
});

export const referenceState = replica.table('reference_state', {
  referenceId: uuid('reference_id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  approvalStatus: text('approval_status').notNull(),
  sourceVersion: bigint('source_version', { mode: 'bigint' }).notNull(),
  syncedAt: timestampColumn('synced_at').notNull().defaultNow(),
});

export const projectReferenceScope = replica.table('project_reference_scope', {
  projectId: uuid('project_id').notNull(),
  referenceId: uuid('reference_id').notNull(),
  accountId: uuid('account_id').notNull(),
  status: text('status', { enum: ['Active', 'Removed'] }).notNull(),
  sourceVersion: bigint('source_version', { mode: 'bigint' }).notNull(),
  syncedAt: timestampColumn('synced_at').notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.projectId, table.referenceId] })]);

export const projectState = replica.table('project_state', {
  projectId: uuid('project_id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  status: text('status', { enum: ['Active', 'Archived'] }).notNull(),
  deletedAt: timestampColumn('deleted_at'),
  purgeAfter: timestampColumn('purge_after'),
  sourceVersion: bigint('source_version', { mode: 'bigint' }).notNull(),
  syncedAt: timestampColumn('synced_at').notNull().defaultNow(),
});
