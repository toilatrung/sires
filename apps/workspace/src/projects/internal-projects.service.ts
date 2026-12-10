// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Phần đọc của workspace cho service khác (docs/api-design/internal/workspace.yaml, PID-00044 S05): context bundle, danh bạ
// project, tìm kiếm. Chạy bằng vai trò _app trong giao dịch của tài khoản trong token (RLS). Truy cập ngoài phạm vi của token
// không trả dữ liệu và ghi Audit Event từ chối vào tài khoản của token (kiến trúc 10.4, CTX-ISOLATION-001).

import { Inject, Injectable } from '@nestjs/common';
import type { WorkspaceInternal } from '@sires/contracts';
import {
  emitAudit,
  ProblemException,
  type ServiceAuthContext,
  type TenantDatabase,
  type TenantTransaction,
  withAccountTransaction,
} from '@sires/platform';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { WORKSPACE_SERVICE } from '../auth/service-auth';
import { APP_DB } from '../db/database.module';
import { researchContextVersion, researchProject } from '../db/schema';
import type { Caller } from './caller';
import type { SearchQuery } from './project-input';
import { missingEssentials } from './project-rules';
import { type ContextVersionRow, type ProjectRow, toContextContent, toResearchContextVersion, toResearchProject } from './project-view';

type Operations = WorkspaceInternal.operations;
type Ok<K extends keyof Operations> = Operations[K] extends { responses: { 200: { content: { 'application/json': infer T } } } } ? T : never;
export type ProjectContextBundle = Ok<'getProjectContextBundle'>;
export type ProjectDirectory = Ok<'getProjectDirectory'>;
export type SearchHits = Ok<'searchWorkspace'>;

/** Tên của Research Context trong agentScope.read (agent registry, PRD 3.3). */
const RESEARCH_CONTEXT_SCOPE = 'research_context';

/** Lớp của Research Context và tóm tắt project trong bảng ưu tiên PRD 14.2. */
const PROJECT_LAYER = 6;

@Injectable()
export class InternalProjectsService {
  constructor(@Inject(APP_DB) private readonly db: TenantDatabase) {}

  async contextBundle(auth: ServiceAuthContext, projectId: string): Promise<ProjectContextBundle> {
    const accountId = tokenAccount(auth);
    const bundle = await withAccountTransaction(this.db, accountId, async (tx) => {
      const [row] = mayReadProject(auth, projectId)
        ? await tx
            .select({ project: researchProject, context: researchContextVersion })
            .from(researchProject)
            .innerJoin(researchContextVersion, eq(researchContextVersion.id, researchProject.currentContextVersionId))
            .where(eq(researchProject.id, projectId))
        : [];
      if (!row) {
        // Audit Event phải commit: trả về rồi mới ném 404 ở ngoài giao dịch.
        await auditDenied(tx, auth, accountId, 'research_project', { type: 'research_project', id: projectId });
        return undefined;
      }
      return row.project.deletedAt === null ? toBundle(row.project, row.context) : undefined;
    });
    if (!bundle) throw new ProblemException('not_found');
    return bundle;
  }

  /** Chỉ tên, trạng thái và lần hoạt động cuối (OQ-007); tài khoản khác tài khoản của token → danh sách rỗng (H11). */
  async directory(auth: ServiceAuthContext, accountId: string): Promise<ProjectDirectory> {
    const own = tokenAccount(auth);
    return withAccountTransaction(this.db, own, async (tx) => {
      if (accountId.toLowerCase() !== own.toLowerCase()) {
        await auditDenied(tx, auth, own, 'project_directory', { type: 'account', id: accountId });
        return { items: [] };
      }
      const rows = await tx
        .select({
          projectId: researchProject.id,
          name: researchProject.name,
          status: researchProject.status,
          lastActivityAt: researchProject.lastActivityAt,
        })
        .from(researchProject)
        .where(isNull(researchProject.deletedAt))
        .orderBy(desc(researchProject.lastActivityAt), desc(researchProject.id));
      return { items: rows.map((row) => ({ ...row, lastActivityAt: row.lastActivityAt.toISOString() })) };
    });
  }

  /** Tìm project theo tên và mô tả ngắn, không phân biệt dấu (kiến trúc 6.7); không tìm tin nhắn (H7). */
  async search(caller: Caller, { q, projectId, limit }: SearchQuery): Promise<SearchHits> {
    const query = sql`websearch_to_tsquery('app.sires_simple', ${q})`;
    const score = sql<number>`ts_rank(${researchProject.searchTsv}, ${query})`;
    const rows = await withAccountTransaction(this.db, caller.accountId, (tx) =>
      tx
        .select({ id: researchProject.id, name: researchProject.name, score })
        .from(researchProject)
        .where(
          and(
            isNull(researchProject.deletedAt),
            sql`${researchProject.searchTsv} @@ ${query}`,
            projectId === undefined ? undefined : eq(researchProject.id, projectId),
          ),
        )
        .orderBy(desc(score), desc(researchProject.id))
        .limit(limit),
    );
    return { items: rows.map((row) => ({ objectType: 'project', objectId: row.id, projectId: row.id, title: row.name, score: row.score })) };
  }
}

/** Không có tài khoản trong token thì không có dữ liệu nào để đọc. */
function tokenAccount(auth: ServiceAuthContext): string {
  if (!auth.accountId) throw new ProblemException('not_found');
  return auth.accountId;
}

/**
 * agent-core chỉ đọc bằng token Agent Run của đúng project và có research_context trong phạm vi (EC13). Service khác trong
 * x-callers (planning) tự ký token: projectId trong token, nếu có, phải là project được đọc.
 */
function mayReadProject(auth: ServiceAuthContext, projectId: string): boolean {
  const sameProject = auth.projectId?.toLowerCase() === projectId.toLowerCase();
  if (auth.caller !== 'agent-core') return auth.projectId === undefined || sameProject;
  return auth.actor.type === 'agent' && sameProject && (auth.agentScope?.read ?? []).includes(RESEARCH_CONTEXT_SCOPE);
}

async function auditDenied(
  tx: TenantTransaction,
  auth: ServiceAuthContext,
  accountId: string,
  subject: 'research_project' | 'project_directory',
  object: { type: string; id: string },
): Promise<void> {
  await emitAudit(tx, {
    producer: WORKSPACE_SERVICE,
    accountId,
    projectId: auth.projectId,
    actor: auth.actor,
    action: `${subject}.access_denied`,
    objectType: object.type,
    objectId: object.id,
    summary: 'Từ chối truy cập ngoài phạm vi của token',
  });
}

function toBundle(project: ProjectRow, context: ContextVersionRow): ProjectContextBundle {
  const { name, shortDescription, status } = toResearchProject(project);
  return {
    project: toResearchProject(project),
    researchContext: toResearchContextVersion(context),
    missingEssentials: missingEssentials(context),
    bundle: {
      entries: [
        {
          ref: { type: 'research_context_version', id: context.id, version: context.versionNumber },
          layer: PROJECT_LAYER,
          content: toContextContent(context),
        },
        {
          ref: { type: 'research_project', id: project.id, version: project.rowVersion },
          layer: PROJECT_LAYER,
          title: name,
          content: { name, ...(shortDescription === undefined ? {} : { shortDescription }), status },
        },
      ],
    },
  };
}
