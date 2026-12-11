// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import {
  assertIfMatch,
  emitAudit,
  findTransition,
  parseIdempotencyKey,
  ProblemException,
  runIdempotent,
  type TenantDatabase,
  type TenantTransaction,
  uuidv7,
  withAccountTransaction,
  writeEvent,
} from '@sires/platform';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type QueryResultRow } from 'pg';
import { workflowStateMachine } from '../domain/state-machines';
import { workflowSteps } from '../db/schema';
import {
  WORKFLOW_DISPATCH,
  type CreateWorkflow,
  type RecoveryDecision,
  type Workflow,
  type WorkflowDispatch,
  type WorkflowEngine,
  type WorkflowRun,
  type WorkflowScope,
  type WorkflowStatus,
  type WorkflowStep,
  type WorkflowType,
} from './workflow-engine';

export const WORKFLOW_DATABASE = Symbol('orchestration.WorkflowDatabase');
const SWEEP_INTERVAL_MS = 10_000;
const HEARTBEAT_TIMEOUT_MS = 120_000;
const TERMINAL = new Set<WorkflowStatus>(['Succeeded', 'Failed', 'Cancelled']);
const SYSTEM = { type: 'system', component: 'workflow-engine' } as const;
const INTERRUPTED = { code: 'interrupted', message: 'Agent Run mất heartbeat' } as const;
const NO_USAGE = { noData: true, inputTokens: null, outputTokens: null, calls: 0 };

type WorkflowRow = QueryResultRow & {
  id: string;
  account_id: string;
  project_id: string;
  type: WorkflowType;
  status: WorkflowStatus;
  row_version: number;
  task_id: string | null;
  current_step_id: string | null;
  last_checkpoint_id: string | null;
  heartbeat_at: string | Date | null;
  pause_requested: boolean;
};

type ListFilters = {
  projectId?: string;
  taskId?: string;
  type?: WorkflowType;
  statuses?: WorkflowStatus[];
  after?: string;
  limit: number;
};

type Action = 'pauseWorkflow' | 'resumeWorkflow' | 'cancelWorkflow' | 'decideWorkflowRecovery';

@Injectable()
export class WorkflowDatabase implements OnApplicationShutdown {
  private readonly appPool = process.env.DATABASE_APP_URL
    ? new Pool({ connectionString: process.env.DATABASE_APP_URL })
    : undefined;
  private readonly systemPool = process.env.DATABASE_SYSTEM_URL
    ? new Pool({ connectionString: process.env.DATABASE_SYSTEM_URL })
    : undefined;
  readonly app = this.appPool && drizzle(this.appPool);
  readonly system = this.systemPool && drizzle(this.systemPool);

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.appPool?.end(), this.systemPool?.end()]);
  }
}

@Injectable()
export class WorkflowEngineService implements WorkflowEngine, OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(WorkflowEngineService.name);
  private timer?: NodeJS.Timeout;
  private activeSweep?: Promise<unknown>;

  constructor(
    @Inject(WORKFLOW_DATABASE) private readonly database: Pick<WorkflowDatabase, 'app' | 'system'>,
    @Inject(WORKFLOW_DISPATCH) private readonly dispatch: WorkflowDispatch,
  ) {}

  onModuleInit(): void {
    if (!this.database.system) return;
    const runSweep = () => {
      if (this.activeSweep) return;
      this.activeSweep = this.sweep()
        .catch(() => this.logger.error('Workflow sweep failed'))
        .finally(() => {
          this.activeSweep = undefined;
        });
    };
    runSweep();
    this.timer = setInterval(runSweep, SWEEP_INTERVAL_MS).unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.activeSweep;
  }

  private get app(): TenantDatabase {
    if (!this.database.app) throw new ProblemException('service_unavailable');
    return this.database.app;
  }

  async create(scope: WorkflowScope, input: CreateWorkflow): Promise<Workflow> {
    if (scope.projectId && scope.projectId !== input.projectId) throw new ProblemException('caller_not_allowed');
    const id = input.id ?? uuidv7();
    return withAccountTransaction(this.app, scope.accountId, async (tx) => {
      const [workflow] = (
        await tx
          .execute<WorkflowRow>(
            sql`
        INSERT INTO app.workflow (id, account_id, project_id, type, task_id, plan_version_id, triggered_by,
          created_by, idempotency_key, subject_type, subject_id, scholar_search_limit, scholar_search_used, step_count)
        VALUES (${id}, ${scope.accountId}, ${input.projectId}, ${input.type}, ${input.taskId ?? null},
          ${input.planVersionId ?? null}, ${scope.actor}, ${scope.actor}, ${input.idempotencyKey},
          ${input.subject?.type ?? null}, ${input.subject?.id ?? null},
          ${input.type === 'discovery' ? (input.scholarLimit ?? 0) : null},
          ${input.type === 'discovery' ? 0 : null}, ${input.steps.length})
        ON CONFLICT (account_id, idempotency_key) DO NOTHING RETURNING *
      `,
          )
          .catch((error: unknown) => {
            const cause = error instanceof Error ? error.cause : undefined;
            if (
              cause &&
              typeof cause === 'object' &&
              'constraint' in cause &&
              cause.constraint === 'workflow_one_active_per_task_uq'
            ) {
              throw new ProblemException('active_workflow_exists', { cause });
            }
            throw error;
          })
      ).rows;
      if (!workflow) {
        const [existing] = (
          await tx.execute<{
            id: string;
            project_id: string;
            type: WorkflowType;
          }>(sql`SELECT id, project_id, type FROM app.workflow
          WHERE account_id = ${scope.accountId} AND idempotency_key = ${input.idempotencyKey}`)
        ).rows;
        if (!existing) throw new ProblemException('not_found');
        if (
          existing.project_id !== input.projectId ||
          existing.type !== input.type ||
          (input.id && existing.id !== input.id)
        ) {
          throw new ProblemException('idempotency_key_reused');
        }
        return this.read(tx, scope.accountId, existing.id);
      }
      for (const [index, step] of input.steps.entries()) {
        await tx.execute(sql`INSERT INTO app.workflow_step
          (account_id, project_id, workflow_id, "order", description, assigned_agent, created_by)
          VALUES (${scope.accountId}, ${input.projectId}, ${id}, ${index + 1}, ${step.description},
                  ${step.assignedAgent ?? null}, ${scope.actor})`);
      }
      await writeEvent(tx, {
        producer: 'orchestration',
        accountId: scope.accountId,
        projectId: input.projectId,
        actor: scope.actor,
        type: 'workflow.created',
        aggregate: { type: 'workflow', id, version: workflow.row_version },
        data: { workflowId: id, workflowType: input.type, taskId: input.taskId, activationId: input.activationId },
      });
      await this.dispatchNext(tx, workflow, scope, false);
      return this.read(tx, scope.accountId, id);
    });
  }

  get(accountId: string, id: string, projectId?: string): Promise<Workflow> {
    return withAccountTransaction(this.app, accountId, async (tx) => {
      const workflow = await this.read(tx, accountId, id);
      if (projectId && workflow.projectId !== projectId) throw new ProblemException('not_found');
      return workflow;
    });
  }

  list(accountId: string, filters: ListFilters) {
    return withAccountTransaction(this.app, accountId, async (tx) => {
      const predicates = [sql`account_id = ${accountId}`];
      if (filters.projectId) predicates.push(sql`project_id = ${filters.projectId}`);
      if (filters.taskId) predicates.push(sql`task_id = ${filters.taskId}`);
      if (filters.type) predicates.push(sql`type = ${filters.type}`);
      if (filters.statuses?.length)
        predicates.push(
          sql`status IN (${sql.join(
            filters.statuses.map((status) => sql`${status}`),
            sql`, `,
          )})`,
        );
      if (filters.after) predicates.push(sql`id < ${filters.after}`);
      const { rows } = await tx.execute<{
        workflow: Workflow;
      }>(sql`SELECT ${workflowSummary} AS workflow FROM app.workflow w
        WHERE ${sql.join(predicates, sql` AND `)} ORDER BY id DESC LIMIT ${filters.limit + 1}`);
      const page = rows.slice(0, filters.limit);
      return {
        items: page.map(({ workflow }) => workflow),
        nextCursor: rows.length > filters.limit ? (page.at(-1)?.workflow.id ?? null) : null,
      };
    });
  }

  async applyAction(
    scope: WorkflowScope,
    id: string,
    operation: Action,
    key: string | undefined,
    ifMatch: string | undefined,
    input?: RecoveryDecision | { reason?: string },
  ): Promise<Workflow> {
    const result = await runIdempotent(
      this.app,
      {
        accountId: scope.accountId,
        key: parseIdempotencyKey(key),
        operation,
        body: { id, ifMatch, input, projectId: scope.projectId },
      },
      async (tx) => {
        const workflow = await this.lock(tx, scope.accountId, id);
        if (scope.projectId && scope.projectId !== workflow.project_id) throw new ProblemException('not_found');
        assertIfMatch(ifMatch, workflow.row_version);
        if (operation === 'pauseWorkflow') {
          await this.pause(tx, workflow, scope);
        } else if (operation === 'resumeWorkflow') {
          if (workflow.status !== 'Paused') this.invalidTransition(workflow);
          const { rows } = await tx.execute(sql`SELECT 1 FROM app.workflow_step s
          JOIN app.interactive_agent_prompt p ON p.id = s.open_prompt_id
          WHERE s.workflow_id = ${id} AND s.id = ${workflow.current_step_id} AND p.status = 'Open'`);
          const resumed = await this.changeStatus(tx, workflow, scope, rows.length ? 'Waiting for User' : 'Running');
          if (resumed.status === 'Running') await this.advance(tx, resumed, scope);
        } else if (operation === 'cancelWorkflow') {
          if (workflow.status === 'Created') this.invalidTransition(workflow);
          await this.cancel(tx, workflow, scope);
        } else {
          if (workflow.status !== 'Interrupted' || !input || !('decision' in input)) this.invalidTransition(workflow);
          if (input.decision === 'cancel') {
            await this.cancel(tx, workflow, scope);
          } else {
            if (input.stepId && input.stepId !== workflow.current_step_id) this.invalidTransition(workflow);
            let recoveryNotice: Workflow['lastError'];
            if (input.decision === 'continue') {
              const recovery = await this.read(tx, scope.accountId, id);
              const checkpoint = recovery.lastCheckpoint;
              if (!checkpoint?.consistent) this.invalidTransition(workflow);
              if (checkpoint.id !== workflow.last_checkpoint_id) {
                recoveryNotice = recovery.lastError;
                await tx.execute(sql`UPDATE app.workflow SET last_checkpoint_id = ${checkpoint.id} WHERE id = ${id}`);
              }
            }
            const running = await this.changeStatus(tx, workflow, scope, 'Running', false, recoveryNotice);
            await this.dispatchNext(tx, running, scope, true);
          }
        }
        return { status: 200, body: await this.read(tx, scope.accountId, id) };
      },
    );
    return result.body as Workflow;
  }

  async attachRun(tx: TenantTransaction, ref: WorkflowRun, recovery: boolean): Promise<void> {
    const attached = await tx.execute(sql`UPDATE app.workflow_step SET current_agent_run_id = ${ref.agentRunId},
      awaiting_slot_since = NULL, attempt_count = attempt_count + ${recovery ? 0 : 1}
      WHERE account_id = ${ref.accountId} AND workflow_id = ${ref.workflowId} AND id = ${ref.stepId}`);
    if (!attached.rowCount) throw new ProblemException('not_found');
  }

  startRun(ref: WorkflowRun, at = new Date(), leaseOwner?: string): Promise<boolean> {
    return this.runTransaction(ref, async (tx, workflow, scope) => {
      if (!['Running', 'Created'].includes(workflow.status)) return false;
      if (workflow.pause_requested) return false;
      const run = await tx.execute(sql`UPDATE app.agent_run SET status = 'Running', started_at = ${at.toISOString()}
        WHERE id = ${ref.agentRunId} AND workflow_id = ${ref.workflowId} AND step_id = ${ref.stepId} AND status = 'Pending'`);
      if (!run.rowCount) return false;
      await tx.execute(
        sql`UPDATE app.workflow_step SET status = 'Running' WHERE id = ${ref.stepId} AND status <> 'Running'`,
      );
      await this.setHeartbeat(tx, ref.workflowId, at);
      if (leaseOwner !== undefined) {
        await tx.execute(sql`UPDATE app.workflow SET lease_owner = ${leaseOwner} WHERE id = ${ref.workflowId}`);
      }
      if (workflow.status === 'Created') {
        await this.changeStatus(tx, workflow, scope, 'Running', true);
      }
      return true;
    });
  }

  heartbeat(ref: WorkflowRun, at = new Date()): Promise<boolean> {
    return this.runTransaction(ref, async (tx, workflow) => {
      if (workflow.status !== 'Running' && workflow.status !== 'Paused') return false;
      if (!(await this.runningRun(tx, ref))) return false;
      await this.setHeartbeat(tx, ref.workflowId, at);
      return true;
    });
  }

  completeRun(ref: WorkflowRun, output: Record<string, unknown>, refs: readonly unknown[] = []): Promise<boolean> {
    return this.runTransaction(
      ref,
      async (tx, workflow, scope) => {
        if ((workflow.status !== 'Running' && workflow.status !== 'Paused') || !(await this.runningRun(tx, ref))) {
          await this.discardLateResult(tx, ref);
          return false;
        }
        const savedRefs = JSON.stringify(refs);
        await tx.execute(sql`UPDATE app.agent_run SET status = 'Succeeded', ended_at = now(),
        structured_output = ${output}, output_refs = ${savedRefs}::jsonb, usage = ${NO_USAGE}
        WHERE id = ${ref.agentRunId}`);
        await tx.execute(sql`UPDATE app.workflow_step SET status = 'Succeeded', output_refs = ${savedRefs}::jsonb
        WHERE id = ${ref.stepId}`);
        const [checkpoint] = (
          await tx.execute<{ id: string }>(sql`INSERT INTO app.checkpoint
        (account_id, project_id, workflow_id, step_id, sequence, step_statuses, saved_output_refs, open_prompt_ids, consistent, created_by)
        SELECT ${ref.accountId}, ${workflow.project_id}, ${ref.workflowId}, ${ref.stepId},
          (SELECT coalesce(max(sequence), 0) + 1 FROM app.checkpoint WHERE workflow_id = ${ref.workflowId}),
          jsonb_object_agg(id, status),
          (SELECT coalesce(jsonb_agg(output.ref ORDER BY s."order", output.position), '[]'::jsonb)
           FROM app.workflow_step s
           CROSS JOIN LATERAL jsonb_array_elements(s.output_refs) WITH ORDINALITY AS output(ref, position)
           WHERE s.workflow_id = ${ref.workflowId}),
          ARRAY(SELECT id FROM app.interactive_agent_prompt WHERE workflow_id = ${ref.workflowId} AND status = 'Open'),
          true, ${scope.actor}
        FROM app.workflow_step WHERE workflow_id = ${ref.workflowId} RETURNING id`)
        ).rows;
        await tx.execute(sql`UPDATE app.workflow SET last_checkpoint_id = ${checkpoint?.id},
        heartbeat_at = NULL WHERE id = ${workflow.id}`);
        await this.writeUsage(tx, ref.agentRunId);
        if (workflow.status === 'Running') {
          if (workflow.pause_requested) await this.changeStatus(tx, workflow, scope, 'Paused');
          else await this.advance(tx, workflow, scope);
        }
        return true;
      },
      true,
    );
  }

  async sweep(at = new Date()): Promise<number> {
    const system = this.database.system;
    if (!system) throw new ProblemException('service_unavailable');
    // Architecture 5.4 budgets one scheduler interval within the two-minute detection window.
    const cutoff = new Date(at.getTime() - HEARTBEAT_TIMEOUT_MS + SWEEP_INTERVAL_MS).toISOString();
    const { rows } = await system.execute<{ id: string; account_id: string }>(sql`
      SELECT w.id, w.account_id FROM app.workflow w
      WHERE w.status = 'Running' AND w.heartbeat_at <= ${cutoff}
        AND EXISTS (SELECT 1 FROM app.workflow_step s JOIN app.agent_run r ON r.id = s.current_agent_run_id
          WHERE s.id = w.current_step_id AND r.workflow_id = w.id AND r.step_id = s.id AND r.status = 'Running')
      ORDER BY w.heartbeat_at LIMIT 100`);
    let interrupted = 0;
    for (const row of rows) {
      interrupted += await withAccountTransaction(system, row.account_id, async (tx) => {
        const workflow = await this.lock(tx, row.account_id, row.id);
        if (
          workflow.status !== 'Running' ||
          !workflow.heartbeat_at ||
          new Date(workflow.heartbeat_at) > new Date(cutoff)
        )
          return 0;
        const [run] = (
          await tx.execute<{ id: string }>(sql`UPDATE app.agent_run r SET status = 'Failed', error = ${INTERRUPTED},
          ended_at = ${at.toISOString()}, usage = ${NO_USAGE}
          FROM app.workflow_step s WHERE s.id = ${workflow.current_step_id} AND r.id = s.current_agent_run_id
            AND r.step_id = s.id AND r.workflow_id = ${row.id} AND r.status = 'Running' RETURNING r.id`)
        ).rows;
        if (!run) return 0;
        await this.writeUsage(tx, run.id);
        await tx.execute(sql`UPDATE app.workflow_step SET status = 'Failed' WHERE id = ${workflow.current_step_id}`);
        await this.changeStatus(tx, workflow, { accountId: row.account_id, actor: SYSTEM }, 'Interrupted', false, {
          ...INTERRUPTED,
          agentRunId: run.id,
        });
        return 1;
      });
    }
    return interrupted;
  }

  private async runTransaction(
    ref: WorkflowRun,
    work: (tx: TenantTransaction, workflow: WorkflowRow, scope: WorkflowScope) => Promise<boolean>,
    isResult = false,
  ): Promise<boolean> {
    return withAccountTransaction(this.database.system ?? this.app, ref.accountId, async (tx) => {
      const workflow = await this.lock(tx, ref.accountId, ref.workflowId);
      if (workflow.current_step_id !== ref.stepId) {
        if (isResult) await this.discardLateResult(tx, ref);
        return false;
      }
      const [active] = await tx
        .select({ id: workflowSteps.id })
        .from(workflowSteps)
        .where(and(eq(workflowSteps.id, ref.stepId), eq(workflowSteps.currentAgentRunId, ref.agentRunId)));
      if (!active) {
        if (isResult) await this.discardLateResult(tx, ref);
        return false;
      }
      return work(tx, workflow, { accountId: ref.accountId, actor: SYSTEM });
    });
  }

  private async discardLateResult(tx: TenantTransaction, ref: WorkflowRun) {
    await tx.execute(sql`UPDATE app.agent_run SET discarded = true
      WHERE id = ${ref.agentRunId} AND workflow_id = ${ref.workflowId} AND step_id = ${ref.stepId}
        AND status IN ('Failed', 'Cancelled') AND NOT discarded`);
  }

  private async runningRun(tx: TenantTransaction, ref: WorkflowRun): Promise<boolean> {
    const run = await tx.execute(sql`SELECT 1 FROM app.agent_run WHERE id = ${ref.agentRunId}
      AND workflow_id = ${ref.workflowId} AND step_id = ${ref.stepId} AND status = 'Running'`);
    return Boolean(run.rowCount);
  }

  private async writeUsage(tx: TenantTransaction, runId: string) {
    await tx.execute(sql`INSERT INTO app.usage_ledger (account_id, project_id, task_id, source,
      source_id, agent, provider_connection_id, provider, model, calls, unavailable, at)
      SELECT account_id, project_id, task_id, 'agent_run', id, agent, provider_connection_id,
        provider, model, (usage ->> 'calls')::integer, true, ended_at FROM app.agent_run WHERE id = ${runId}
      ON CONFLICT (source, source_id) DO NOTHING`);
  }

  private async setHeartbeat(tx: TenantTransaction, id: string, at: Date): Promise<void> {
    await tx.execute(sql`UPDATE app.workflow SET heartbeat_at = greatest(heartbeat_at, ${at.toISOString()}::timestamptz)
      WHERE id = ${id} AND (heartbeat_at IS NULL OR heartbeat_at < ${at.toISOString()}::timestamptz)`);
  }

  private async lock(tx: TenantTransaction, accountId: string, id: string): Promise<WorkflowRow> {
    const [row] = (
      await tx.execute<WorkflowRow>(sql`SELECT * FROM app.workflow
      WHERE account_id = ${accountId} AND id = ${id} FOR UPDATE`)
    ).rows;
    if (!row) throw new ProblemException('not_found');
    return row;
  }

  private invalidTransition(workflow: WorkflowRow): never {
    throw new ProblemException('invalid_transition', { currentState: workflow.status });
  }

  private async changeStatus(
    tx: TenantTransaction,
    from: WorkflowRow,
    scope: WorkflowScope,
    status: WorkflowStatus,
    firstRun = false,
    lastError?: Workflow['lastError'],
  ): Promise<WorkflowRow> {
    if (!findTransition(workflowStateMachine, from.status, status)) this.invalidTransition(from);
    const [row] = (
      await tx.execute<WorkflowRow>(sql`UPDATE app.workflow SET status = ${status},
      started_at = CASE WHEN ${status} = 'Running' THEN coalesce(started_at, now()) ELSE started_at END,
      ended_at = CASE WHEN ${TERMINAL.has(status)} THEN now() ELSE NULL END,
      pause_requested = false,
      last_error = ${lastError ?? null}, updated_by = ${scope.actor}
      WHERE id = ${from.id} RETURNING *`)
    ).rows;
    if (!row) throw new ProblemException('not_found');
    await writeEvent(tx, {
      producer: 'orchestration',
      accountId: row.account_id,
      projectId: row.project_id,
      actor: scope.actor,
      type: 'workflow.status_changed',
      aggregate: { type: 'workflow', id: row.id, version: row.row_version },
      data: {
        objectType: 'workflow',
        objectId: row.id,
        fromState: from.status,
        toState: status,
        taskId: row.task_id ?? undefined,
        workflowType: row.type,
        firstRun,
        lastError,
      },
    });
    await emitAudit(tx, {
      producer: 'orchestration',
      accountId: row.account_id,
      projectId: row.project_id,
      actor: scope.actor,
      action: 'workflow.status_changed',
      objectType: 'workflow',
      objectId: row.id,
      objectVersion: row.row_version,
      fromState: from.status,
      toState: status,
      summary: from.status === 'Interrupted' && status === 'Running' ? lastError?.message : undefined,
    });
    return row;
  }

  private async cancel(tx: TenantTransaction, workflow: WorkflowRow, scope: WorkflowScope): Promise<void> {
    await this.changeStatus(tx, workflow, scope, 'Cancelled');
    await tx.execute(sql`UPDATE app.workflow_step SET status = 'Cancelled'
      WHERE workflow_id = ${workflow.id} AND status IN ('Pending','Running','Waiting for User')`);
    await tx.execute(sql`UPDATE app.agent_run SET status = 'Cancelled', ended_at = now()
      WHERE workflow_id = ${workflow.id} AND status IN ('Pending','Running')`);
    await tx.execute(sql`UPDATE app.interactive_agent_prompt SET status = 'Cancelled'
      WHERE workflow_id = ${workflow.id} AND status = 'Open'`);
  }

  private async pause(tx: TenantTransaction, workflow: WorkflowRow, scope: WorkflowScope): Promise<void> {
    if (!findTransition(workflowStateMachine, workflow.status, 'Paused')) this.invalidTransition(workflow);
    if (workflow.status === 'Running') {
      const active = await tx.execute(sql`SELECT 1 FROM app.workflow_step s
        JOIN app.agent_run r ON r.id = s.current_agent_run_id AND r.step_id = s.id AND r.workflow_id = s.workflow_id
        WHERE s.id = ${workflow.current_step_id} AND r.status = 'Running'`);
      if (active.rowCount) {
        if (!workflow.pause_requested) {
          await tx.execute(sql`UPDATE app.workflow SET pause_requested = true, updated_by = ${scope.actor}
            WHERE id = ${workflow.id}`);
        }
        return;
      }
    }
    await this.changeStatus(tx, workflow, scope, 'Paused');
  }

  private async hasUnfinishedSteps(tx: TenantTransaction, id: string): Promise<boolean> {
    const result = await tx.execute(sql`SELECT 1 FROM app.workflow_step
      WHERE workflow_id = ${id} AND status <> 'Succeeded' LIMIT 1`);
    return Boolean(result.rowCount);
  }

  private async advance(tx: TenantTransaction, workflow: WorkflowRow, scope: WorkflowScope) {
    if (!(await this.dispatchNext(tx, workflow, scope, false)) && !(await this.hasUnfinishedSteps(tx, workflow.id))) {
      await this.changeStatus(tx, workflow, scope, 'Succeeded');
    }
  }

  private async dispatchNext(
    tx: TenantTransaction,
    row: WorkflowRow,
    scope: WorkflowScope,
    recovery: boolean,
  ): Promise<boolean> {
    if (row.pause_requested) return false;
    const [next] = (
      await tx.execute<{ id: string; status: WorkflowStep['status']; active_run: boolean }>(sql`
      SELECT s.id, s.status, EXISTS(SELECT 1 FROM app.agent_run r WHERE r.id = s.current_agent_run_id
        AND r.status IN ('Pending','Running')) AS active_run
      FROM app.workflow_step s WHERE s.workflow_id = ${row.id} AND s.status <> 'Succeeded'
      ORDER BY s."order" LIMIT 1`)
    ).rows;
    if (!next || next.active_run || (!recovery && next.status !== 'Pending')) return false;
    await tx.execute(
      sql`UPDATE app.workflow SET current_step_id = ${next.id}, heartbeat_at = NULL WHERE id = ${row.id}`,
    );
    const workflow = await this.read(tx, row.account_id, row.id);
    const step = workflow.steps?.find((candidate) => candidate.id === next.id);
    if (!step) throw new ProblemException('not_found');
    const outcome = await this.dispatch.dispatch(tx, { workflow, step, agentRunId: uuidv7(), recovery });
    if (outcome === 'agent_not_ready') {
      // Pending → Running → Failed uses the domain and database state machine for the step.
      await tx.execute(
        sql`UPDATE app.workflow_step SET status = 'Running' WHERE id = ${next.id} AND status <> 'Running'`,
      );
      await tx.execute(sql`UPDATE app.workflow_step SET status = 'Failed' WHERE id = ${next.id}`);
      const current = row.status === 'Created' ? await this.changeStatus(tx, row, scope, 'Running', true) : row;
      await this.changeStatus(tx, current, scope, 'Failed', false, {
        code: 'agent_not_ready',
        message: 'Agent chưa sẵn sàng',
      });
    }
    return true;
  }

  private async read(tx: TenantTransaction, accountId: string, id: string): Promise<Workflow> {
    const [result] = (
      await tx.execute<{ workflow: Workflow; skipped_through: number | null }>(sql`
      SELECT ${workflowSummary} || jsonb_build_object(
      'lastCheckpointId', c.id,
      'lastCheckpoint', CASE WHEN c.id IS NOT NULL THEN jsonb_build_object('id', c.id, 'stepId', c.step_id, 'sequence', c.sequence,
        'stepStatuses', c.step_statuses, 'savedOutputRefs', c.saved_output_refs, 'openPromptIds', c.open_prompt_ids,
        'consistent', c.consistent, 'at', c.at) END,
      'steps', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', s.id, 'order', s."order",
        'description', s.description, 'status', s.status, 'assignedAgent', s.assigned_agent, 'attemptCount', s.attempt_count,
        'inputRefs', s.input_refs, 'outputRefs', s.output_refs, 'openPromptId', s.open_prompt_id,
        'agentRunIds', ARRAY(SELECT r.id FROM app.agent_run r WHERE r.step_id = s.id ORDER BY r.created_at, r.id)
      )) ORDER BY s."order") FROM app.workflow_step s WHERE s.workflow_id = w.id), '[]'::jsonb)
      ) AS workflow, CASE WHEN c.id <> latest.id THEN latest.sequence END AS skipped_through
      FROM app.workflow w
      LEFT JOIN app.checkpoint latest ON latest.id = w.last_checkpoint_id AND latest.workflow_id = w.id
      LEFT JOIN LATERAL (
        SELECT candidate.* FROM app.checkpoint candidate
        WHERE candidate.workflow_id = w.id AND (
          (w.status <> 'Interrupted' AND candidate.id = latest.id)
          OR (w.status = 'Interrupted' AND candidate.consistent AND candidate.sequence <= latest.sequence)
        )
        ORDER BY candidate.sequence DESC LIMIT 1
      ) c ON true
      WHERE w.id = ${id} AND w.account_id = ${accountId}`)
    ).rows;
    if (!result) throw new ProblemException('not_found');
    const { workflow, skipped_through: skippedThrough } = result;
    if (workflow.lastCheckpoint && skippedThrough !== null) {
      const { sequence } = workflow.lastCheckpoint;
      workflow.lastError = {
        ...workflow.lastError,
        code: INTERRUPTED.code,
        message: `Dùng checkpoint ${sequence}. Không dùng được bản chụp từ checkpoint ${sequence + 1} đến ${skippedThrough}. Các đầu ra đã đăng ký vẫn còn, kết quả chưa hoàn tất của bước bị gián đoạn phải chạy lại.`,
      };
    }
    return workflow;
  }
}

const workflowSummary = sql`jsonb_strip_nulls(jsonb_build_object(
  'id', w.id, 'accountId', w.account_id, 'projectId', w.project_id, 'createdAt', w.created_at,
  'createdBy', w.created_by, 'updatedAt', w.updated_at, 'updatedBy', w.updated_by, 'rowVersion', w.row_version,
  'type', w.type, 'taskId', w.task_id, 'planVersionId', w.plan_version_id, 'triggeredBy', w.triggered_by,
  'status', w.status, 'currentStepId', w.current_step_id, 'startedAt', w.started_at, 'endedAt', w.ended_at,
  'lastError', w.last_error, 'idempotencyKey', w.idempotency_key,
  'subject', CASE WHEN w.subject_id IS NOT NULL THEN jsonb_build_object('id', w.subject_id, 'type', w.subject_type) END,
  'scholarSearch', CASE WHEN w.type = 'discovery' THEN jsonb_build_object(
    'limit', w.scholar_search_limit, 'used', w.scholar_search_used, 'limitReached', w.scholar_limit_reached) END
)) || jsonb_build_object('lastCheckpointId', w.last_checkpoint_id)`;
