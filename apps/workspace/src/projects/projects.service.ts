// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Lệnh và truy vấn của ResearchProject, ResearchContextVersion (PID-00044). Mọi truy vấn chạy bằng vai trò _app trong giao
// dịch của tài khoản trong token (RLS): project của tài khoản khác không thấy được, trả 404 như không tồn tại. Lệnh ghi
// khóa dòng project, đổi dữ liệu, ghi outbox và Audit Event trong cùng một giao dịch.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  assertIfMatch,
  parseIdempotencyKey,
  ProblemException,
  runIdempotent,
  type TenantDatabase,
  type TenantTransaction,
  uuidv7,
  withAccountTransaction,
} from '@sires/platform';
import { and, asc, count, desc, eq, gt, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { APP_DB } from '../db/database.module';
import { conversation, pendingAction, researchContextVersion, researchProject } from '../db/schema';
import { ACTIVE_WORKFLOWS, type ActiveWorkflows } from './active-workflows';
import type { Caller } from './caller';
import { CLOCK, type Clock } from './clock';
import { PROJECT_LIFECYCLE_HOOK, type ProjectLifecycleHook } from './lifecycle-hook';
import {
  auditContextVersion,
  auditProject,
  type Command,
  type ProjectChange,
  publishContextVersioned,
  publishLifecycleChanged,
} from './project-events';
import {
  type ContextVersionCreate,
  encodeCursor,
  type ProjectCreate,
  type ProjectListQuery,
  type ProjectSort,
  type ProjectUpdate,
} from './project-input';
import {
  archiveProject,
  assertProjectWritable,
  changedContextFields,
  nextVersionNumber,
  normalizeContext,
  type ProjectLifecycle,
  restoreProject,
  softDeleteProject,
  unarchiveProject,
} from './project-rules';
import {
  type ProjectRow,
  type ResearchContextVersion,
  type ResearchProject,
  toResearchContextVersion,
  toResearchProject,
} from './project-view';

export interface ProjectPage {
  items: ResearchProject[];
  nextCursor: string | null;
}

/** Header Idempotency-Key và nội dung request dùng để nhận ra lần gửi lại. */
export interface IdempotentInput {
  readonly key: string | undefined;
  readonly body: unknown;
}

type HeaderValue = string | undefined;

@Injectable()
export class ProjectsService {
  constructor(
    @Inject(APP_DB) private readonly db: TenantDatabase,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional() @Inject(ACTIVE_WORKFLOWS) private readonly activeWorkflows?: ActiveWorkflows,
    @Optional() @Inject(PROJECT_LIFECYCLE_HOOK) private readonly lifecycleHook?: ProjectLifecycleHook,
  ) {}

  async list(caller: Caller, query: ProjectListQuery): Promise<ProjectPage> {
    const { column, descending, value, cursorValue } = SORTS[query.sort];
    const filters: SQL[] =
      query.status === 'deleted'
        ? [isNotNull(researchProject.deletedAt), gt(researchProject.purgeAfter, this.clock())]
        : [isNull(researchProject.deletedAt)];
    if (query.status && query.status !== 'deleted') filters.push(eq(researchProject.status, query.status));
    if (query.after) {
      const position = sql`(${cursorValue(query.after.value)}, ${query.after.id}::uuid)`;
      filters.push(sql`(${column}, ${researchProject.id}) ${sql.raw(descending ? '<' : '>')} ${position}`);
    }
    const direction = descending ? desc : asc;
    const rows = await withAccountTransaction(this.db, caller.accountId, (tx) =>
      tx
        .select({ project: researchProject, value })
        .from(researchProject)
        .where(and(...filters))
        .orderBy(direction(column), direction(researchProject.id))
        .limit(query.limit + 1),
    );
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(({ project }) => toResearchProject(project)),
      nextCursor: last && rows.length > query.limit ? encodeCursor(query.sort, { value: last.value, id: last.project.id }) : null,
    };
  }

  /** Project, Research Context v1 và Conversation của project trong một giao dịch (H3). */
  create(caller: Caller, input: ProjectCreate, request: IdempotentInput): Promise<ResearchProject> {
    return this.idempotent(caller, 'createProject', 201, request, async (command) => {
      const { tx, now } = command;
      const { accountId, actor } = caller;
      const projectId = uuidv7();
      const contextVersionId = uuidv7();
      const project = single(
        await tx
          .insert(researchProject)
          .values({
            id: projectId,
            accountId,
            name: input.name,
            shortDescription: input.shortDescription,
            agentResponseLanguage: input.agentResponseLanguage,
            currentContextVersionId: contextVersionId,
            lastActivityAt: now,
            createdAt: now,
            createdBy: actor,
          })
          .returning(),
      );
      const version = single(
        await tx
          .insert(researchContextVersion)
          .values({
            ...normalizeContext(input.context),
            id: contextVersionId,
            accountId,
            projectId,
            versionNumber: 1,
            confirmedBy: actor,
            createdAt: now,
            createdBy: actor,
          })
          .returning(),
      );
      await tx.insert(conversation).values({ id: uuidv7(), accountId, scope: 'project', projectId, createdAt: now, createdBy: actor });
      await publishLifecycleChanged(command, project, 'created');
      await publishContextVersioned(command, version);
      await auditProject(command, project, 'created', { toState: project.status });
      return toResearchProject(project);
    });
  }

  get(caller: Caller, projectId: string): Promise<ResearchProject> {
    return withAccountTransaction(this.db, caller.accountId, async (tx) => {
      const project = await findLiveProject(tx, projectId);
      return toResearchProject(project, await this.summary(tx, projectId));
    });
  }

  update(caller: Caller, projectId: string, patch: ProjectUpdate, ifMatch: HeaderValue): Promise<ResearchProject> {
    return this.command(caller, async (command) => {
      const before = await lockLiveProject(command.tx, projectId);
      assertIfMatch(ifMatch, before.rowVersion);
      assertProjectWritable(before);
      const project = await this.save(command, projectId, patch);
      const renamed = project.name !== before.name;
      await auditProject(command, project, 'updated', {
        summary: renamed ? `Đổi tên project từ “${before.name}” thành “${project.name}”` : 'Sửa thông tin project',
      });
      return toResearchProject(project);
    });
  }

  /** Active → Archived (APR-08); còn Workflow hoạt động → 409. */
  archive(caller: Caller, projectId: string, key: HeaderValue): Promise<ResearchProject> {
    return this.idempotent(caller, 'archiveProject', 200, { key, body: { projectId } }, async (command) => {
      const before = await lockLiveProject(command.tx, projectId);
      const after = archiveProject(before, command.now);
      await this.assertNoActiveWorkflow(command.tx, projectId);
      return this.changeLifecycle(command, before, after, 'archived');
    });
  }

  /** Archived → Active; gọi lặp là chuyển sai trạng thái (EC08). */
  unarchive(caller: Caller, projectId: string): Promise<ResearchProject> {
    return this.command(caller, async (command) => {
      const before = await lockLiveProject(command.tx, projectId);
      return this.changeLifecycle(command, before, unarchiveProject(before), 'unarchived');
    });
  }

  /** Xóa mềm (APR-08), khôi phục được trong 30 ngày; còn Workflow hoạt động → 409. */
  softDelete(caller: Caller, projectId: string, key: HeaderValue): Promise<ResearchProject> {
    return this.idempotent(caller, 'deleteProject', 200, { key, body: { projectId } }, async (command) => {
      const before = await lockLiveProject(command.tx, projectId);
      await this.assertNoActiveWorkflow(command.tx, projectId);
      return this.changeLifecycle(command, before, softDeleteProject(before, command.now), 'deleted');
    });
  }

  /** Khôi phục project đã xóa mềm khi chưa tới purgeAfter. */
  restore(caller: Caller, projectId: string): Promise<ResearchProject> {
    return this.command(caller, async (command) => {
      const before = found(await command.tx.select().from(researchProject).where(eq(researchProject.id, projectId)).for('update'));
      return this.changeLifecycle(command, before, restoreProject(before, command.now), 'restored');
    });
  }

  getContextVersion(caller: Caller, projectId: string, contextVersionId: string): Promise<ResearchContextVersion> {
    return withAccountTransaction(this.db, caller.accountId, async (tx) => {
      await findLiveProject(tx, projectId);
      const [version] = await tx
        .select()
        .from(researchContextVersion)
        .where(and(eq(researchContextVersion.projectId, projectId), eq(researchContextVersion.id, contextVersionId)));
      if (!version) throw new ProblemException('not_found');
      return toResearchContextVersion(version);
    });
  }

  /** Mọi version của project, mới nhất trước. */
  listContextVersions(caller: Caller, projectId: string): Promise<{ items: ResearchContextVersion[] }> {
    return withAccountTransaction(this.db, caller.accountId, async (tx) => {
      await findLiveProject(tx, projectId);
      const rows = await tx
        .select()
        .from(researchContextVersion)
        .where(eq(researchContextVersion.projectId, projectId))
        .orderBy(desc(researchContextVersion.versionNumber));
      return { items: rows.map(toResearchContextVersion) };
    });
  }

  /** Version mới và project trỏ tới nó; khóa dòng project nên hai lệnh đồng thời không trùng số version (EC20). */
  createContextVersion(
    caller: Caller,
    projectId: string,
    input: ContextVersionCreate,
    request: IdempotentInput,
  ): Promise<ResearchContextVersion> {
    const idempotent = { key: request.key, body: { projectId, body: request.body } };
    return this.idempotent(caller, 'createContextVersion', 201, idempotent, async (command) => {
      const { tx, now } = command;
      const project = await lockLiveProject(tx, projectId);
      assertProjectWritable(project);
      const { basedOnVersionId, ...context } = input;
      if (basedOnVersionId !== undefined && basedOnVersionId.toLowerCase() !== project.currentContextVersionId) {
        throw new ProblemException('base_revision_mismatch');
      }
      // Version chỉ được thêm ở đây và luôn thành bản hiện hành: bản hiện hành có số lớn nhất.
      const current = single(
        await tx.select().from(researchContextVersion).where(eq(researchContextVersion.projectId, projectId))
          .orderBy(desc(researchContextVersion.versionNumber)).limit(1),
      );
      const content = normalizeContext(context);
      const version = single(
        await tx
          .insert(researchContextVersion)
          .values({
            ...content,
            id: uuidv7(),
            accountId: caller.accountId,
            projectId,
            versionNumber: nextVersionNumber(current.versionNumber),
            confirmedBy: caller.actor,
            createdAt: now,
            createdBy: caller.actor,
          })
          .returning(),
      );
      await this.save(command, projectId, { currentContextVersionId: version.id });
      await publishContextVersioned(command, version, changedContextFields(current, content));
      await auditContextVersion(command, version);
      return toResearchContextVersion(version);
    });
  }

  /** Số liệu Overview workspace có (H2); taskCounts, hasApprovedPlan thuộc PID-00064. */
  private async summary(tx: TenantTransaction, projectId: string): Promise<ResearchProject['summary']> {
    const open = and(eq(pendingAction.projectId, projectId), eq(pendingAction.status, 'Open'));
    const [pending] = await tx.select({ open: count() }).from(pendingAction).where(open);
    const activeWorkflows = await this.activeWorkflows?.count(tx, projectId);
    return { openPendingActions: pending?.open ?? 0, ...(activeWorkflows === undefined ? {} : { activeWorkflows }) };
  }

  /** Không có cổng thì không biết còn Workflow hay không: từ chối, không coi là 0. */
  private async assertNoActiveWorkflow(tx: TenantTransaction, projectId: string): Promise<void> {
    if (!this.activeWorkflows) throw new ProblemException('service_unavailable');
    if ((await this.activeWorkflows.count(tx, projectId)) > 0) throw new ProblemException('active_workflow_exists');
  }

  /** Phần chung của bốn lệnh vòng đời: dòng project, hook, một sự kiện và một Audit Event trong cùng giao dịch. */
  private async changeLifecycle(
    command: Command,
    before: ProjectRow,
    after: ProjectLifecycle,
    change: Exclude<ProjectChange, 'created'>,
  ): Promise<ResearchProject> {
    const { status, archivedAt, deletedAt, purgeAfter, statusBeforeDeletion } = after;
    const project = await this.save(command, before.id, { status, archivedAt, deletedAt, purgeAfter, statusBeforeDeletion });
    await this.lifecycleHook?.onLifecycleChanged(command.tx, project, change);
    await publishLifecycleChanged(command, project, change);
    const needsApproval = change === 'archived' || change === 'deleted';
    await auditProject(command, project, change, {
      ...(needsApproval ? { apr: 'APR-08' } : {}),
      // Xóa và khôi phục không đổi status: trạng thái của Audit Event là deleted.
      fromState: change === 'restored' ? 'deleted' : before.status,
      toState: change === 'deleted' ? 'deleted' : project.status,
      accountLevel: change === 'deleted' || change === 'restored',
    });
    return toResearchProject(project);
  }

  /** Ghi thay đổi của một lệnh lên dòng project đã khóa; mọi lệnh ghi cập nhật last_activity_at (H8). */
  private async save({ tx, caller, now }: Command, projectId: string, changes: Partial<ProjectRow>): Promise<ProjectRow> {
    return single(
      await tx
        .update(researchProject)
        .set({ ...changes, lastActivityAt: now, updatedBy: caller.actor })
        .where(eq(researchProject.id, projectId))
        .returning(),
    );
  }

  private command<T>(caller: Caller, work: (command: Command) => Promise<T>): Promise<T> {
    return withAccountTransaction(this.db, caller.accountId, (tx) => work({ tx, caller, now: this.clock() }));
  }

  /**
   * Lệnh có Idempotency-Key. Dùng runIdempotent thay cho @Idempotent của IdempotencyModule: nội dung so khớp phải gồm id
   * trong đường dẫn (`request.body`), vì archive và delete không có body, cùng khóa cho project khác phải là 422.
   */
  private async idempotent<T>(
    caller: Caller,
    operation: string,
    status: number,
    request: IdempotentInput,
    work: (command: Command) => Promise<T>,
  ): Promise<T> {
    const key = parseIdempotencyKey(request.key);
    const result = await runIdempotent(this.db, { accountId: caller.accountId, key, operation, body: request.body }, async (tx) => ({
      status,
      body: await work({ tx, caller, now: this.clock() }),
    }));
    return result.body as T;
  }
}

const isLive = (projectId: string) => and(eq(researchProject.id, projectId), isNull(researchProject.deletedAt));

/** Project chưa xóa của tài khoản trong giao dịch; không có, khác tài khoản (RLS) hay đã xóa mềm → 404 (EC04, EC12). */
async function findLiveProject(tx: TenantTransaction, projectId: string): Promise<ProjectRow> {
  return found(await tx.select().from(researchProject).where(isLive(projectId)));
}

/** Như {@link findLiveProject}, khóa dòng: hai lệnh ghi trên cùng project chạy lần lượt. */
async function lockLiveProject(tx: TenantTransaction, projectId: string): Promise<ProjectRow> {
  return found(await tx.select().from(researchProject).where(isLive(projectId)).for('update'));
}

function found<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) throw new ProblemException('not_found');
  return row;
}

/** Dòng duy nhất của RETURNING. */
function single<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error('lệnh ghi không trả về dòng nào');
  return row;
}

type TimeColumn = typeof researchProject.lastActivityAt | typeof researchProject.createdAt;

/** Thời điểm đi trong cursor bằng micro giây nguyên, đúng độ chính xác của timestamptz. */
const byTime = (column: TimeColumn) => ({
  column,
  descending: true,
  value: sql<string>`(extract(epoch from ${column}) * 1000000)::bigint::text`,
  cursorValue: (value: string) => sql`'epoch'::timestamptz + ${value}::bigint * interval '1 microsecond'`,
});

/** Thời điểm: mới nhất trước; tên: A → Z. Cùng giá trị thì theo id. */
const SORTS = {
  lastActivityAt: byTime(researchProject.lastActivityAt),
  createdAt: byTime(researchProject.createdAt),
  name: {
    column: researchProject.name,
    descending: false,
    value: sql<string>`${researchProject.name}`,
    cursorValue: (value: string) => sql`${value}::text`,
  },
} satisfies Record<ProjectSort, unknown>;
