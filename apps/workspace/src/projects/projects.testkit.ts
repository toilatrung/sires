// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Chỉ dùng trong test (tsconfig.build.json loại *.testkit.ts): ứng dụng workspace thật (Fastify, guard, problem+json) trên
// PostgreSQL đã migrate, nối bằng vai trò thật _app và _system, với đồng hồ giả (H4) và cổng Workflow hoạt động giả.

import { randomUUID } from 'node:crypto';
import { Global, Module, type Type } from '@nestjs/common';
import type { PublicApi } from '@sires/contracts';
import {
  type AuditEvent,
  createServiceApp,
  type EventEnvelope,
  generateServiceKeys,
  HealthModule,
  issueAgentRunToken,
  issueServiceToken,
} from '@sires/platform';
import { eq } from 'drizzle-orm';
import { vi } from 'vitest';
import { NO_OUTGOING_SIGNER, WorkspaceAuthModule } from '../auth/service-auth';
import { DatabaseModule } from '../db/database.module';
import { startWorkspacePostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { researchProject } from '../db/schema';
import { manifest } from '../manifest';
import { ACTIVE_WORKFLOWS, type ActiveWorkflows } from './active-workflows';
import { PROJECT_LIFECYCLE_HOOK, type ProjectLifecycleHook } from './lifecycle-hook';
import { ProjectsModule } from './projects.module';

export type Project = PublicApi.components['schemas']['ResearchProject'];

export const DAY_MS = 24 * 60 * 60 * 1000;

export interface CallOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface OutboxRecord extends Record<string, unknown> {
  kind: 'event' | 'audit' | 'command';
  routing_key: string;
  payload: EventEnvelope;
}

export type ProjectsApp = Awaited<ReturnType<typeof startProjectsApp>>;

const DATABASE = 'workspace_projects';

/** `modules` thay module của cổng Workflow hoạt động giả (S07 đưa bản sao thật vào). */
export async function startProjectsApp(options: { modules?: Type<unknown>[] } = {}) {
  const pg = await startWorkspacePostgres();
  await pg.createDatabase(DATABASE);
  await runMigrations(pg.url(DATABASE));
  vi.stubEnv('OTEL_SDK_DISABLED', 'true');
  vi.stubEnv('DATABASE_APP_URL', pg.url(DATABASE, 'app'));
  vi.stubEnv('DATABASE_SYSTEM_URL', pg.url(DATABASE, 'system'));

  const keys = generateServiceKeys();
  const clock = { now: new Date('2026-12-01T08:00:00.000Z') };
  /** Số Workflow hoạt động theo project của cổng giả. */
  const activeWorkflows = new Map<string, number>();
  const gate: ActiveWorkflows = { count: async (_tx, projectId) => activeWorkflows.get(projectId) ?? 0 };

  /** Lời gọi hook vòng đời: trạng thái đọc lại trong chính giao dịch của lệnh; `fail` làm hook ném lỗi. */
  const hook = { calls: [] as { projectId: string; change: string; rowVersion: number }[], fail: false };
  const lifecycleHook: ProjectLifecycleHook = {
    onLifecycleChanged: async (tx, project, change) => {
      const [row] = await tx.select().from(researchProject).where(eq(researchProject.id, project.id));
      hook.calls.push({ projectId: project.id, change, rowVersion: row?.rowVersion ?? 0 });
      if (hook.fail) throw new Error('hook lỗi');
    },
  };

  @Global()
  @Module({
    providers: [{ provide: PROJECT_LIFECYCLE_HOOK, useValue: lifecycleHook }],
    exports: [PROJECT_LIFECYCLE_HOOK],
  })
  class RecordingHookModule {}

  @Global()
  @Module({ providers: [{ provide: ACTIVE_WORKFLOWS, useValue: gate }], exports: [ACTIVE_WORKFLOWS] })
  class FakeActiveWorkflowsModule {}

  @Module({
    imports: [
      HealthModule.forService(manifest),
      DatabaseModule,
      WorkspaceAuthModule.forRoot({ service: 'workspace', publicKeys: keys.publicKeys, signer: NO_OUTGOING_SIGNER }),
      ...(options.modules ?? [FakeActiveWorkflowsModule]),
      RecordingHookModule,
      ProjectsModule.forRoot({ clock: () => clock.now }),
    ],
  })
  class TestApplication {}

  const app = await createServiceApp(TestApplication, manifest, { logDestination: { write: () => undefined } });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const researcher = (accountId: string) =>
    issueServiceToken(keys.signer('gateway'), { audience: 'workspace', actor: { type: 'researcher', accountId }, accountId });

  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, request: CallOptions = {}) => {
    const contentType = method === 'PATCH' ? 'application/merge-patch+json' : 'application/json';
    const response = await app.inject({
      method,
      url,
      headers: {
        ...(request.token ? { authorization: `Bearer ${request.token}` } : {}),
        ...(request.body === undefined ? {} : { 'content-type': contentType }),
        ...request.headers,
      },
      ...(request.body === undefined ? {} : { payload: JSON.stringify(request.body) }),
    });
    return { status: response.statusCode, headers: response.headers, body: response.body === '' ? undefined : response.json() };
  };

  const admin = <R extends Record<string, unknown>>(text: string, values?: unknown[]) => pg.admin<R>(DATABASE, text, values);
  const outbox = (accountId: string) =>
    admin<OutboxRecord>('SELECT kind, routing_key, payload FROM app.outbox WHERE account_id = $1 ORDER BY id', [accountId]);

  return {
    pg,
    database: DATABASE,
    clock,
    activeWorkflows,
    hook,
    admin,
    call,
    /** Token Researcher do gateway ký. */
    researcher,
    /** Token Agent Run do orchestration ký (act.type = agent, sub = agent-core). */
    agent: (accountId: string, projectId?: string, read: string[] = ['research_context']) =>
      issueAgentRunToken(keys.signer('orchestration'), {
        audience: ['workspace'], agent: 'orchestrator', agentRunId: randomUUID(), agentScope: { read }, accountId, projectId,
      }),
    /** Token actor system do `service` ký. */
    system: (service: 'gateway' | 'planning' | 'agent-core' | 'library', accountId?: string, projectId?: string) =>
      issueServiceToken(keys.signer(service), {
        audience: 'workspace', actor: { type: 'system', component: service }, accountId, projectId,
      }),
    outbox,
    events: async (accountId: string) => (await outbox(accountId)).filter((row) => row.kind === 'event').map((row) => row.payload),
    audits: async (accountId: string) =>
      (await outbox(accountId)).filter((row) => row.kind === 'audit').map((row) => row.payload.data as unknown as AuditEvent),
    /** Tạo project qua API bằng token Researcher của tài khoản. */
    createProject: async (accountId: string, body: Record<string, unknown> = {}): Promise<Project> => {
      const response = await call('POST', '/projects', {
        token: await researcher(accountId),
        headers: { 'idempotency-key': randomUUID() },
        body: { name: 'Đề tài mẫu', context: { researchQuestion: 'Câu hỏi nghiên cứu' }, ...body },
      });
      if (response.status !== 201) throw new Error(`createProject: ${response.status} ${JSON.stringify(response.body)}`);
      return response.body as Project;
    },
    /** Đặt Archived thẳng trong database, cho test không phụ thuộc archiveProject. */
    forceArchive: (projectId: string) =>
      admin("UPDATE app.research_project SET status = 'Archived', archived_at = now() WHERE id = $1", [projectId]),
    stop: async () => {
      await app.close();
      await pg.stop();
      vi.unstubAllEnvs();
    },
  };
}
