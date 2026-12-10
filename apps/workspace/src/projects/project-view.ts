// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Dòng database → ResearchProject, ResearchContextVersion của hợp đồng. Cột NULL thì trường vắng.

import type { PublicApi } from '@sires/contracts';
import type { researchContextVersion, researchProject } from '../db/schema';

type Schemas = PublicApi.components['schemas'];
export type ResearchProject = Schemas['ResearchProject'];
export type ResearchContextVersion = Schemas['ResearchContextVersion'];
export type ProjectRow = typeof researchProject.$inferSelect;
export type ContextVersionRow = typeof researchContextVersion.$inferSelect;

type Present<T> = { [K in keyof T]: Exclude<T[K], null> | (null extends T[K] ? undefined : never) };

function withoutNull<T extends object>(value: T): Present<T> {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null && field !== undefined)) as Present<T>;
}

const iso = (value: Date | null): string | null => value?.toISOString() ?? null;

export function toResearchProject(row: ProjectRow, summary?: ResearchProject['summary']): ResearchProject {
  return withoutNull({
    id: row.id,
    accountId: row.accountId,
    name: row.name,
    shortDescription: row.shortDescription,
    status: row.status,
    currentContextVersionId: row.currentContextVersionId,
    agentResponseLanguage: row.agentResponseLanguage,
    lastActivityAt: row.lastActivityAt.toISOString(),
    archivedAt: iso(row.archivedAt),
    deletedAt: iso(row.deletedAt),
    purgeAfter: iso(row.purgeAfter),
    statusBeforeDeletion: row.statusBeforeDeletion,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    updatedAt: iso(row.updatedAt),
    updatedBy: row.updatedBy,
    rowVersion: row.rowVersion,
    summary: summary ?? null,
  });
}

/** Nội dung Research Context, không có metadata của bản ghi, cho context của agent. */
export function toContextContent(row: ContextVersionRow): Schemas['ResearchContextInput'] {
  return withoutNull({
    researchQuestion: row.researchQuestion,
    objectives: row.objectives,
    domain: row.domain,
    keywords: row.keywords,
    scope: row.scope,
    constraints: row.constraints,
    outputType: row.outputType,
    manuscriptLanguage: row.manuscriptLanguage,
    citationStyle: row.citationStyle,
  });
}

/** Bản ghi bất biến, bảng không có row_version: rowVersion luôn là 1. */
export function toResearchContextVersion(row: ContextVersionRow): ResearchContextVersion {
  return withoutNull({
    id: row.id,
    accountId: row.accountId,
    projectId: row.projectId,
    versionNumber: row.versionNumber,
    ...toContextContent(row),
    sourceMessageId: row.sourceMessageId,
    confirmedBy: row.confirmedBy,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    rowVersion: 1,
  });
}
