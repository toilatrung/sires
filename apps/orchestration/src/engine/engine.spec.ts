// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Test, type TestingModule } from '@nestjs/testing';
import {
  createServiceApp,
  deriveDevServiceKeys,
  EventConsumer,
  formatEtag,
  issueServiceToken,
  uuidv7,
} from '@sires/platform';
import { startRabbitMq } from '@sires/testing';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { startOrchestrationPostgres, type OrchestrationPostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { manifest } from '../manifest';
import { WORKFLOW_DISPATCH, type Workflow, type WorkflowDispatch, type WorkflowRun } from './workflow-engine';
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

  async function pointToInconsistentCheckpoint(run: WorkflowRun, sequence: number) {
    const checkpointId = uuidv7();
    await pg.admin(
      DB,
      `WITH bad_checkpoint AS (
        INSERT INTO app.checkpoint (id, account_id, project_id, workflow_id, step_id, sequence,
          step_statuses, saved_output_refs, open_prompt_ids, consistent, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, '{}', '[]', '{}', false, $7) RETURNING id
      )
      UPDATE app.workflow SET last_checkpoint_id = bad_checkpoint.id
      FROM bad_checkpoint WHERE app.workflow.id = $4`,
      [checkpointId, accountId, projectId, run.workflowId, run.stepId, sequence, scope.actor],
    );
    return checkpointId;
  }

  async function bootService(rabbitMqUrl?: string): Promise<TestingModule> {
    vi.stubEnv('DATABASE_APP_URL', pg.url(DB, 'app'));
    vi.stubEnv('DATABASE_SYSTEM_URL', pg.url(DB, 'system'));
    vi.stubEnv('RABBITMQ_URL', rabbitMqUrl);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WORKFLOW_DISPATCH)
      .useValue(dispatch)
      .compile();
    try {
      return await module.init();
    } catch (error) {
      await module.close();
      throw error;
    }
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

  it('AC02, EC02 — service khởi động lại, phát hiện gián đoạn và giữ checkpoint', async () => {
    let before: TestingModule | undefined;
    let after: TestingModule | undefined;
    try {
      before = await bootService();
      const running = before.get(WorkflowEngineService);
      const workflow = await running.create(scope, {
        projectId,
        type: 'discovery',
        idempotencyKey: uuidv7(),
        steps: [{ description: 'first' }, { description: 'second' }],
      });
      const first = latest(workflow.id);
      expect(await running.sweep(cutoff)).toBe(0);
      expect(await running.startRun(first)).toBe(true);
      expect(await running.completeRun(first, { accepted: true })).toBe(true);
      const second = latest(workflow.id);
      expect(second.stepId).not.toBe(first.stepId);
      const checkpoint = (await running.get(accountId, workflow.id)).lastCheckpointId;
      expect(checkpoint).toBeTruthy();
      expect(await running.startRun(second)).toBe(true);
      const heartbeatAt = new Date();
      expect(await running.heartbeat(second, heartbeatAt)).toBe(true);
      expect(await running.sweep(new Date(heartbeatAt.getTime() + 110_000 - 1))).toBe(0);
      await before.close();
      before = undefined;

      // Làm trôi thời gian trong lúc service dừng bằng cách lùi heartbeat đã lưu 2 phút.
      await pg.admin(DB, "UPDATE app.workflow SET heartbeat_at = now() - interval '2 minutes' WHERE id = $1", [
        workflow.id,
      ]);
      after = await bootService();
      const restarted = after.get(WorkflowEngineService);
      expect(restarted).not.toBe(running);
      await expect.poll(async () => (await restarted.get(accountId, workflow.id)).status).toBe('Interrupted');
      expect(latest(workflow.id)).toEqual(second);
      const interrupted = await restarted.get(accountId, workflow.id);
      const recovered = await restarted.applyAction(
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
      expect(dispatched.filter((item) => item.stepId === first.stepId)).toHaveLength(1);
      expect(await restarted.completeRun(second, {})).toBe(false);
    } finally {
      await Promise.all([before?.close(), after?.close()]);
      vi.unstubAllEnvs();
    }
  });

  it('WF-06.E1 — dùng checkpoint nhất quán gần nhất và giữ đủ đầu ra có phiên bản', async () => {
    const { id } = await create(uuidv7(), 3);
    const referenceId = uuidv7();
    const a = { type: 'reference', id: referenceId, version: 1 };
    const b = { type: 'reference', id: referenceId, version: 2 };
    const first = latest(id);
    expect(await engine.startRun(first, old)).toBe(true);
    expect(await engine.completeRun(first, {}, [a])).toBe(true);
    const firstCheckpoint = (await engine.get(accountId, id)).lastCheckpoint;
    expect(firstCheckpoint).toMatchObject({ sequence: 1, savedOutputRefs: [a] });

    const second = latest(id);
    expect(await engine.startRun(second, old)).toBe(true);
    expect(await engine.completeRun(second, {}, [b])).toBe(true);
    const secondCheckpoint = (await engine.get(accountId, id)).lastCheckpoint;
    expect(secondCheckpoint).toMatchObject({ sequence: 2, savedOutputRefs: [a, b] });
    const snapshots = await pg.admin<{ saved_output_refs: unknown[] }>(
      DB,
      'SELECT saved_output_refs FROM app.checkpoint WHERE workflow_id = $1 ORDER BY sequence',
      [id],
    );
    expect(snapshots.map((row) => row.saved_output_refs)).toEqual([[a], [a, b]]);

    const stopped = latest(id);
    expect(await engine.startRun(stopped, old)).toBe(true);
    expect(await engine.sweep(cutoff)).toBe(1);
    await pointToInconsistentCheckpoint(stopped, 3);
    const badId = await pointToInconsistentCheckpoint(stopped, 4);
    const interrupted = await engine.get(accountId, id);
    expect(interrupted).toMatchObject({
      status: 'Interrupted',
      lastCheckpointId: secondCheckpoint?.id,
      lastCheckpoint: secondCheckpoint,
      lastError: { code: 'interrupted', message: expect.stringContaining('từ checkpoint 3 đến 4') },
    });
    expect(latest(id)).toEqual(stopped);

    const version = formatEtag(interrupted.rowVersion);
    const recover = () =>
      engine.applyAction(scope, id, 'decideWorkflowRecovery', 'fallback', version, { decision: 'continue' });
    const recovered = await recover();
    expect(recovered).toMatchObject({
      status: 'Running',
      lastCheckpointId: secondCheckpoint?.id,
      lastCheckpoint: secondCheckpoint,
      lastError: interrupted.lastError,
      steps: [{ status: 'Succeeded', outputRefs: [a] }, { status: 'Succeeded', outputRefs: [b] }, { attemptCount: 1 }],
    });
    expect(latest(id)).toMatchObject({ stepId: stopped.stepId, recovery: true });
    expect(latest(id).agentRunId).not.toBe(stopped.agentRunId);
    expect(await recover()).toEqual(recovered);
    expect(dispatched.filter((run) => run.workflowId === id)).toHaveLength(4);
    const audit = await pg.admin<{ summary: string }>(
      DB,
      `SELECT payload #>> '{data,summary}' AS summary FROM app.outbox
        WHERE routing_key = 'audit.recorded' AND payload #>> '{data,objectId}' = $1
          AND payload #>> '{data,fromState}' = 'Interrupted' AND payload #>> '{data,toState}' = 'Running'`,
      [id],
    );
    expect(audit).toEqual([{ summary: interrupted.lastError?.message }]);
    const bad = await pg.admin<{ consistent: boolean }>(DB, 'SELECT consistent FROM app.checkpoint WHERE id = $1', [
      badId,
    ]);
    expect(bad).toEqual([{ consistent: false }]);
  });

  it('WF-06.E1 — không giao Run mới khi không còn checkpoint nhất quán', async () => {
    const { id } = await create(uuidv7());
    const stopped = latest(id);
    expect(await engine.startRun(stopped, old)).toBe(true);
    expect(await engine.sweep(cutoff)).toBe(1);
    await pointToInconsistentCheckpoint(stopped, 1);
    const interrupted = await engine.get(accountId, id);
    expect(interrupted).toMatchObject({ status: 'Interrupted', lastCheckpoint: null, lastCheckpointId: null });
    const version = formatEtag(interrupted.rowVersion);
    await expect(
      engine.applyAction(scope, id, 'decideWorkflowRecovery', 'no-consistent', version, { decision: 'continue' }),
    ).rejects.toMatchObject({ status: 409, code: 'invalid_transition' });
    expect(await engine.get(accountId, id)).toEqual(interrupted);
    expect(latest(id)).toEqual(stopped);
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
      const listUrl = `${await app.getUrl()}/workflows`;
      const authorization = `Bearer ${token}`;
      const read = await fetch(url, { headers: { authorization } });
      expect(read.status).toBe(200);
      const current = await engine.get(accountId, workflow.id);
      expect(read.headers.get('etag')).toBe(formatEtag(current.rowVersion));
      for (const filter of ['status=Running&status=Paused', 'status=Running,Paused']) {
        const list = await fetch(`${listUrl}?${filter}`, { headers: { authorization } });
        expect(list.status).toBe(200);
        const { items } = (await list.json()) as { items: Workflow[] };
        expect(items).toContainEqual(expect.objectContaining({ id: workflow.id, status: 'Running' }));
        expect(items.every(({ status }) => status === 'Running' || status === 'Paused')).toBe(true);
      }
      const invalidFilter = await fetch(`${listUrl}?status=Running&status=Unknown`, { headers: { authorization } });
      expect(invalidFilter.status).toBe(400);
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

  it('service phát workflow.created và workflow.status_changed qua RabbitMQ', async () => {
    const rabbit = await startRabbitMq();
    const workflowId = uuidv7();
    const received: string[] = [];
    const consumer = new EventConsumer({
      db: drizzle(system),
      amqpUrl: rabbit.amqpUrl,
      service: 'planning',
      prefetch: 1,
      handlers: [
        {
          routingKeys: ['workflow.created', 'workflow.status_changed.*'],
          async handle(event) {
            if (event.aggregate.id === workflowId) received.push(event.type);
          },
        },
      ],
    });
    let runtime: TestingModule | undefined;
    try {
      await consumer.start();
      runtime = await bootService(rabbit.amqpUrl);
      const workflowEngine = runtime.get(WorkflowEngineService);
      await workflowEngine.create(scope, {
        id: workflowId,
        projectId,
        type: 'discovery',
        idempotencyKey: workflowId,
        steps: [{ description: 'first' }],
      });
      expect(await workflowEngine.startRun(latest(workflowId))).toBe(true);
      await expect
        .poll(() => [...received], { timeout: 15_000 })
        .toEqual(['workflow.created', 'workflow.status_changed']);
      await expect
        .poll(async () =>
          pg.admin(
            DB,
            "SELECT published_at IS NOT NULL AS confirmed FROM app.outbox WHERE payload #>> '{aggregate,id}' = $1",
            [workflowId],
          ),
        )
        .toEqual([{ confirmed: true }, { confirmed: true }]);
    } finally {
      try {
        await Promise.all([runtime?.close(), consumer.stop()]);
      } finally {
        await rabbit.stop();
        vi.unstubAllEnvs();
      }
    }
  }, 160_000);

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

  it('DEC-53 — giữ prompt Open khi pause và resume, rồi hủy cùng workflow', async () => {
    const workflow = await create(uuidv7());
    const run = latest(workflow.id);
    await engine.startRun(run);
    const promptId = uuidv7();
    await pg.admin(
      DB,
      `INSERT INTO app.interactive_agent_prompt
       (id, account_id, project_id, workflow_id, step_id, created_by_agent_run_id, type, question, pending_action, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'approval', 'Duyệt?', '{}', $7)`,
      [promptId, accountId, projectId, workflow.id, run.stepId, run.agentRunId, scope.actor],
    );
    await pg.admin(DB, "UPDATE app.workflow_step SET status = 'Waiting for User', open_prompt_id = $2 WHERE id = $1", [
      run.stepId,
      promptId,
    ]);
    await pg.admin(DB, "UPDATE app.workflow SET status = 'Waiting for User' WHERE id = $1", [workflow.id]);
    const waiting = await engine.get(accountId, workflow.id);
    const paused = await engine.applyAction(
      scope,
      workflow.id,
      'pauseWorkflow',
      'pause-open-prompt',
      formatEtag(waiting.rowVersion),
    );
    expect(paused.status).toBe('Paused');
    const resumed = await engine.applyAction(
      scope,
      workflow.id,
      'resumeWorkflow',
      'resume-open-prompt',
      formatEtag(paused.rowVersion),
    );
    expect(resumed.status).toBe('Waiting for User');
    expect(dispatched.filter(({ workflowId }) => workflowId === workflow.id)).toHaveLength(1);
    const promptStatus = () =>
      pg.admin(DB, 'SELECT status FROM app.interactive_agent_prompt WHERE id = $1', [promptId]);
    expect(await promptStatus()).toEqual([{ status: 'Open' }]);
    const cancelled = await engine.applyAction(
      scope,
      workflow.id,
      'cancelWorkflow',
      'cancel-open-prompt',
      formatEtag(resumed.rowVersion),
    );
    expect(cancelled.status).toBe('Cancelled');
    expect(await promptStatus()).toEqual([{ status: 'Cancelled' }]);
    expect(await engine.completeRun(run, {})).toBe(false);
    expect(await pg.admin(DB, 'SELECT discarded FROM app.agent_run WHERE id = $1', [run.agentRunId])).toEqual([
      { discarded: true },
    ]);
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
