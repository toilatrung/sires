// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createServiceApp, deriveDevServiceKeys, formatEtag, issueServiceToken, uuidv7 } from '@sires/platform';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { startOrchestrationPostgres, type OrchestrationPostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { manifest } from '../manifest';
import type { WorkflowDispatch, WorkflowRun } from './workflow-engine';
import { WorkflowEngineService } from './workflow-engine.service';

const DB = 'workflow_engine';
const accountId = uuidv7();
const projectId = uuidv7();
const connectionId = uuidv7();
const scope = { accountId, actor: { type: 'researcher', accountId } } as const;
const old = new Date('2026-12-10T00:00:00Z');
const cutoff = new Date(old.getTime() + 120_000);

describe('Workflow Engine trên PostgreSQL', () => {
  let pg: OrchestrationPostgres;
  let app: Pool;
  let system: Pool;
  let engine: WorkflowEngineService;
  const dispatched: Array<WorkflowRun & { recovery: boolean }> = [];
  const dispatch: WorkflowDispatch = {
    async dispatch(tx, { workflow, step, agentRunId, recovery }) {
      if (step.description === 'agent-unavailable') return 'agent_not_ready';
      if (step.description === 'rollback-dispatch') throw new Error('dispatch error');
      await tx.execute(sql`INSERT INTO app.agent_run
        (id, account_id, project_id, workflow_id, step_id, agent, provider_connection_id, provider,
          model, adapter_version, agent_definition_version, prompt_template_version, input_summary, context_manifest, created_by)
        VALUES (${agentRunId}, ${accountId}, ${projectId}, ${workflow.id}, ${step.id}, 'discovery', ${connectionId},
          'openai', 'test-model', 'adapter', 'definition', 'template', 'test', '{}', ${scope.actor})`);
      const ref = { accountId, workflowId: workflow.id, stepId: step.id, agentRunId };
      await engine.attachRun(tx, ref, recovery);
      dispatched.push({ ...ref, recovery });
      return 'accepted';
    },
  };

  beforeAll(async () => {
    pg = await startOrchestrationPostgres();
    await pg.createDatabase(DB);
    await runMigrations(pg.url(DB));
    await pg.admin(
      DB,
      `INSERT INTO replica.project_state (project_id, account_id, status, source_version)
      VALUES ($1, $2, 'Active', 1)`,
      [projectId, accountId],
    );
    app = new Pool({ connectionString: pg.url(DB, 'app') });
    system = new Pool({ connectionString: pg.url(DB, 'system') });
    engine = new WorkflowEngineService({ app: drizzle(app), system: drizzle(system) }, dispatch);
  }, 120_000);

  afterAll(async () => {
    await Promise.all([app?.end(), system?.end()]);
    await pg?.stop();
  });

  async function create(id: string, steps = 1) {
    return engine.create(scope, {
      id,
      projectId,
      type: 'discovery',
      idempotencyKey: id,
      steps: Array.from({ length: steps }, (_, i) => ({ description: `step ${i + 1}` })),
    });
  }

  function latest(workflowId: string) {
    const run = dispatched.findLast((candidate) => candidate.workflowId === workflowId);
    if (!run) throw new Error('Thiếu Agent Run được giao');
    return run;
  }

  it('AC01, EC01 — sweeper và kết quả tranh chấp chỉ có một bên thắng', async () => {
    const workflow = await create(uuidv7());
    const run = latest(workflow.id);
    expect(await engine.startRun(run, old)).toBe(true);
    const [completed, interrupted] = await Promise.all([
      engine.completeRun(run, { accepted: true }),
      engine.sweep(cutoff),
    ]);
    expect(Number(completed) + interrupted).toBe(1);
    const result = await engine.get(accountId, workflow.id);
    expect(result.status).toBe(completed ? 'Succeeded' : 'Interrupted');
    expect(Boolean(result.lastCheckpointId)).toBe(completed);
    const events = await pg.admin<{ state: string }>(
      DB,
      `SELECT payload #>> '{data,toState}' AS state FROM app.outbox
      WHERE payload #>> '{aggregate,id}' = $1 AND payload->>'type' = 'workflow.status_changed' ORDER BY id`,
      [workflow.id],
    );
    expect(events.map(({ state }) => state)).toEqual(['Running', result.status]);
    if (completed) expect(await engine.completeRun(run, { replay: true })).toBe(false);
  });

  it('AC02, EC02 — sweeper bỏ qua Pending, khôi phục giữ checkpoint và bước đã xong', async () => {
    const workflow = await create(uuidv7(), 2);
    const first = latest(workflow.id);
    expect(await engine.sweep(cutoff)).toBe(0);
    await engine.startRun(first, old);
    await engine.completeRun(first, { accepted: true });
    const second = latest(workflow.id);
    expect(second.stepId).not.toBe(first.stepId);
    const checkpoint = (await engine.get(accountId, workflow.id)).lastCheckpointId;
    expect(checkpoint).toBeTruthy();
    await engine.startRun(second, old);
    expect(await engine.sweep(new Date(old.getTime() + 110_000 - 1))).toBe(0);
    expect(await engine.sweep(cutoff)).toBe(1);
    const interrupted = await engine.get(accountId, workflow.id);
    const recovered = await engine.applyAction(
      scope,
      workflow.id,
      'decideWorkflowRecovery',
      'recovery-test',
      formatEtag(interrupted.rowVersion),
      { decision: 'continue' },
    );
    expect(recovered).toMatchObject({
      status: 'Running',
      lastCheckpointId: checkpoint,
      steps: [{ status: 'Succeeded', attemptCount: 1 }, { attemptCount: 1 }],
    });
    expect(latest(workflow.id)).toMatchObject({ stepId: second.stepId, recovery: true });
    expect(latest(workflow.id).agentRunId).not.toBe(second.agentRunId);
    expect(await engine.completeRun(second, {})).toBe(false);
  });

  it('EC03 — giữ UUIDv7 cấp trước và kiểm If-Match với phát lại idempotent', async () => {
    const id = uuidv7();
    const workflow = await create(id);
    expect(workflow.id).toBe(id);
    expect((await create(id)).id).toBe(id);
    expect(dispatched.filter((run) => run.workflowId === id)).toHaveLength(1);
    const run = latest(id);
    await engine.startRun(run, old);
    await expect(
      engine.applyAction(scope, id, 'pauseWorkflow', 'stale-pause', formatEtag(workflow.rowVersion)),
    ).rejects.toMatchObject({ status: 412 });
    const running = await engine.get(accountId, id);
    const version = formatEtag(running.rowVersion);
    const paused = await engine.applyAction(scope, id, 'pauseWorkflow', 'valid-pause', version);
    expect(paused.status).toBe('Running');
    expect(await engine.applyAction(scope, id, 'pauseWorkflow', 'valid-pause', version)).toEqual(paused);
    expect(await engine.completeRun(run, {})).toBe(true);
    expect((await engine.get(accountId, id)).status).toBe('Paused');
    await expect(engine.applyAction(scope, id, 'resumeWorkflow', 'missing-version', undefined)).rejects.toMatchObject({
      status: 428,
    });
  });

  it('trả ETag và kiểm If-Match tại các route workflow của Nest', async () => {
    const workflow = await create(uuidv7());
    await engine.startRun(latest(workflow.id), old);
    const seed = 'orchestration-http-test';
    vi.stubEnv('SERVICE_AUTH_DEV_SEED', seed);
    vi.stubEnv('SERVICE_AUTH_PRIVATE_KEY', undefined);
    vi.stubEnv('SERVICE_AUTH_PUBLIC_KEYS', undefined);
    vi.stubEnv('DATABASE_APP_URL', pg.url(DB, 'app'));
    vi.stubEnv('DATABASE_SYSTEM_URL', undefined);
    const app = await createServiceApp(AppModule, manifest, { logDestination: { write: () => {} } });
    try {
      await app.listen(0, '127.0.0.1');
      const token = await issueServiceToken(deriveDevServiceKeys(seed).signer('gateway'), {
        audience: 'orchestration',
        ...scope,
      });
      const url = `${await app.getUrl()}/workflows/${workflow.id}`;
      const authorization = `Bearer ${token}`;
      const read = await fetch(url, { headers: { authorization } });
      expect(read.status).toBe(200);
      const current = await engine.get(accountId, workflow.id);
      expect(read.headers.get('etag')).toBe(formatEtag(current.rowVersion));
      for (const operation of ['pause', 'resume', 'cancel', 'recovery-decision']) {
        const path = `${url}/${operation}`;
        const body = operation === 'recovery-decision' ? JSON.stringify({ decision: 'continue' }) : undefined;
        const headers = {
          authorization,
          'idempotency-key': uuidv7(),
          ...(body ? { 'content-type': 'application/json' } : {}),
        };
        const missing = await fetch(path, { method: 'POST', headers, body });
        expect(missing.status, operation).toBe(428);
        const stale = await fetch(path, { method: 'POST', headers: { ...headers, 'if-match': '"1"' }, body });
        expect(stale.status, operation).toBe(412);
      }
      const paused = await fetch(`${url}/pause`, {
        method: 'POST',
        headers: { authorization, 'idempotency-key': uuidv7(), 'if-match': formatEtag(current.rowVersion) },
      });
      expect(paused.status).toBe(200);
      expect(((await paused.json()) as { status: string }).status).toBe('Running');
      expect(paused.headers.get('etag')).not.toBe(formatEtag(current.rowVersion));
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });

  it('rollback kết quả, checkpoint và outbox khi lỗi ở bước giao tiếp theo', async () => {
    const workflow = await engine.create(scope, {
      projectId,
      type: 'discovery',
      idempotencyKey: uuidv7(),
      steps: [{ description: 'first' }, { description: 'rollback-dispatch' }],
    });
    const run = latest(workflow.id);
    await engine.startRun(run, new Date());
    const before = await engine.get(accountId, workflow.id);
    await expect(engine.completeRun(run, {})).rejects.toThrow('dispatch error');
    expect(await engine.get(accountId, workflow.id)).toEqual(before);
    expect(await pg.admin(DB, 'SELECT status FROM app.agent_run WHERE id = $1', [run.agentRunId])).toEqual([
      { status: 'Running' },
    ]);
    expect(
      await pg.admin(
        DB,
        "SELECT payload->>'type' AS type FROM app.outbox WHERE payload #>> '{aggregate,id}' = $1 ORDER BY type",
        [workflow.id],
      ),
    ).toEqual([{ type: 'workflow.created' }, { type: 'workflow.status_changed' }]);
  });

  it('chuyển bước và workflow sang Failed khi agent chưa sẵn sàng', async () => {
    const workflow = await engine.create(scope, {
      projectId,
      type: 'discovery',
      idempotencyKey: uuidv7(),
      steps: [{ description: 'agent-unavailable' }],
    });
    expect(workflow).toMatchObject({
      status: 'Failed',
      lastError: { code: 'agent_not_ready' },
      steps: [{ status: 'Failed', agentRunIds: [] }],
    });
  });

  it('chỉ tạo một workflow hoạt động khi hai yêu cầu kích hoạt cùng Task', async () => {
    const taskId = uuidv7();
    const input = { projectId, taskId, type: 'task_execution', steps: [] } as const;
    const results = await Promise.allSettled([
      engine.create(scope, { ...input, idempotencyKey: uuidv7() }),
      engine.create(scope, { ...input, idempotencyKey: uuidv7() }),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { code: 'active_workflow_exists', status: 409 },
    });
  });
});
