// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Quy tắc miền của ResearchProject và ResearchContextVersion (PID-00044 S01; PRD PROJ-CRUD-003, PROJ-CONTEXT-001, 18.2).
// Hàm thuần: không database, không HTTP, thời điểm hiện tại là tham số (H4). Lỗi là lỗi miền, problem.filter.ts đổi sang
// problem+json. Project "chờ purge" (quá purgeAfter mà chưa bị xóa vĩnh viễn) là trạng thái suy ra, không có cột.

import type { PublicApi } from '@sires/contracts';
import { InvalidTransitionError } from '@sires/platform';
import { assertResearchProjectTransition, type ResearchProjectStatus, researchProjectMachine } from '../domain/state-machines';

/** Hạn khôi phục project đã xóa mềm (OQ-030): 30 ngày, như CHECK research_project_deletion_ck của DDL. */
export const RESTORE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Phần vòng đời của một dòng research_project. */
export interface ProjectLifecycle {
  readonly status: ResearchProjectStatus;
  readonly archivedAt: Date | null;
  readonly deletedAt: Date | null;
  readonly purgeAfter: Date | null;
  readonly statusBeforeDeletion: ResearchProjectStatus | null;
}

/** Lệnh ghi vào project Archived (EC02). */
export class ProjectArchivedError extends Error {
  override readonly name = 'ProjectArchivedError';
  readonly code = 'project_archived' as const;
  readonly currentState = 'Archived' as const;

  constructor() {
    super('Project đã lưu trữ chỉ đọc');
  }
}

/** Khôi phục khi đã tới hoặc quá purgeAfter (EC05). */
export class RestoreWindowExpiredError extends Error {
  override readonly name = 'RestoreWindowExpiredError';
  readonly code = 'restore_window_expired' as const;

  constructor() {
    super('Đã quá hạn khôi phục 30 ngày');
  }
}

/** Active → Archived. */
export function archiveProject(project: ProjectLifecycle, now: Date): ProjectLifecycle {
  const { to } = assertResearchProjectTransition(project.status, 'Archived');
  return { ...project, status: to, archivedAt: now };
}

/** Archived → Active. */
export function unarchiveProject(project: ProjectLifecycle): ProjectLifecycle {
  const { to } = assertResearchProjectTransition(project.status, 'Active');
  return { ...project, status: to, archivedAt: null };
}

/** Xóa mềm từ Active hoặc Archived; `status` giữ nguyên. Nơi gọi chỉ đưa vào project chưa xóa (đã xóa là 404). */
export function softDeleteProject(project: ProjectLifecycle, now: Date): ProjectLifecycle {
  return {
    ...project,
    deletedAt: now,
    purgeAfter: new Date(now.getTime() + RESTORE_WINDOW_MS),
    statusBeforeDeletion: project.status,
  };
}

/** Khôi phục về statusBeforeDeletion khi now < purgeAfter; chưa xóa là chuyển sai (EC03), quá hạn là EC05. */
export function restoreProject(project: ProjectLifecycle, now: Date): ProjectLifecycle {
  const { purgeAfter, statusBeforeDeletion } = project;
  if (purgeAfter === null || statusBeforeDeletion === null) {
    throw new InvalidTransitionError(researchProjectMachine.machine, project.status, 'restored');
  }
  if (now.getTime() >= purgeAfter.getTime()) throw new RestoreWindowExpiredError();
  return { ...project, status: statusBeforeDeletion, deletedAt: null, purgeAfter: null, statusBeforeDeletion: null };
}

/** Project Archived chỉ đọc: sửa project và Research Context mới bị từ chối (PID-00044-AC01). */
export function assertProjectWritable(project: Pick<ProjectLifecycle, 'status'>): void {
  if (project.status === 'Archived') throw new ProjectArchivedError();
}

export type ResearchContextInput = PublicApi.components['schemas']['ResearchContextInput'];

/** Nội dung Research Context như lưu ở database: trường vắng là null, mảng vắng là rỗng. */
export interface ResearchContextContent {
  readonly researchQuestion: string;
  readonly objectives: string[];
  readonly domain: string | null;
  readonly keywords: string[];
  readonly scope: string | null;
  readonly constraints: string[];
  readonly outputType: NonNullable<ResearchContextInput['outputType']> | null;
  readonly manuscriptLanguage: NonNullable<ResearchContextInput['manuscriptLanguage']> | null;
  readonly citationStyle: string | null;
}

export type ResearchContextField = keyof ResearchContextInput & keyof ResearchContextContent;

/** Mọi trường của ResearchContextInput, theo thứ tự của hợp đồng (`satisfies`: hợp đồng thêm trường thì không build). */
const CONTEXT_FIELDS = Object.keys({
  researchQuestion: true,
  objectives: true,
  domain: true,
  keywords: true,
  scope: true,
  constraints: true,
  outputType: true,
  manuscriptLanguage: true,
  citationStyle: true,
} satisfies Record<keyof ResearchContextInput, true>) as ResearchContextField[];

export function normalizeContext(input: ResearchContextInput): ResearchContextContent {
  return {
    researchQuestion: input.researchQuestion,
    objectives: input.objectives ?? [],
    domain: input.domain ?? null,
    keywords: input.keywords ?? [],
    scope: input.scope ?? null,
    constraints: input.constraints ?? [],
    outputType: input.outputType ?? null,
    manuscriptLanguage: input.manuscriptLanguage ?? null,
    citationStyle: input.citationStyle ?? null,
  };
}

/** Trường thiết yếu để lập Plan còn trống (PRD 6.2, H12); researchQuestion luôn có, manuscriptLanguage trống là English (DEC-14). */
export function missingEssentials(context: ResearchContextContent): ResearchContextField[] {
  const essentials = ['objectives', 'scope', 'constraints', 'outputType'] as const;
  return essentials.filter((field) => {
    const value = context[field];
    return typeof value === 'string' ? value.trim() === '' : value === null || value.length === 0;
  });
}

/** Số của version mới: lớn nhất hiện có + 1. */
export function nextVersionNumber(latest: number): number {
  return latest + 1;
}

/** Trường của ResearchContextInput có giá trị khác bản hiện hành; mảng so theo thứ tự phần tử (EC20). */
export function changedContextFields(current: ResearchContextContent, next: ResearchContextContent): ResearchContextField[] {
  return CONTEXT_FIELDS.filter((field) => JSON.stringify(current[field]) !== JSON.stringify(next[field]));
}
