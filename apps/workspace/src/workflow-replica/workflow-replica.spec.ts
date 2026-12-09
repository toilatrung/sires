// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Bản sao trạng thái workflow và việc chặn lưu trữ, xóa project (PID-00044 S07; H1): ứng dụng thật với consumer thật,
// PostgreSQL và RabbitMQ thật (cần Docker). Sự kiện workflow.created và workflow.status_changed do test phát thay orchestration.

import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { uuidv7 } from '@sires/platform';
import { startRabbitMq, type StartedRabbitMq } from '@sires/testing';
import { type ChannelModel, type ConfirmChannel, connect } from 'amqplib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type ProjectsApp, startProjectsApp } from '../projects/projects.testkit';
import { UNKNOWN_PROJECT_ID } from './workflow-replica';
import { WorkflowReplicaModule } from './workflow-replica.module';

const EXCHANGE = 'sires.events';

interface StatusChange {
  accountId: string;
  projectId?: string;
  workflowId: string;
  version: number;
  toState?: string;
  id?: string;
}

describe('bản sao trạng thái workflow (PID-00044 S07)', () => {
  let t: ProjectsApp;
  let rabbit: StartedRabbitMq;
  let connection: ChannelModel;
  let channel: ConfirmChannel;

  beforeAll(async () => {
    rabbit = await startRabbitMq();
    vi.stubEnv('RABBITMQ_URL', rabbit.amqpUrl);
    t = await startProjectsApp({ modules: [WorkflowReplicaModule] });
    connection = await connect(rabbit.amqpUrl);
    channel = await connection.createConfirmChannel();
  });

  afterAll(async () => {
    await connection?.close();
    await t?.stop();
    await rabbit?.stop();
  });

  /** Phát một workflow.status_changed như orchestration; trả về id sự kiện. */
  const publish = async ({ accountId, projectId, workflowId, version, toState, id = uuidv7() }: StatusChange) => {
    const envelope = {
      id, type: 'workflow.status_changed', schemaVersion: 1, producer: 'orchestration', occurredAt: new Date().toISOString(),
      accountId, ...(projectId ? { projectId } : {}), actor: { type: 'system', component: 'orchestration' },
      aggregate: { type: 'workflow', id: workflowId, version },
      data: { id: workflowId, fromState: 'Created', ...(toState === undefined ? {} : { toState }) },
    };
    const routingKey = `workflow.status_changed.${(toState ?? 'unknown').toLowerCase().replace(/[^a-z]+/g, '_') || 'unknown'}`;
    channel.publish(EXCHANGE, routingKey, Buffer.from(JSON.stringify(envelope)), { messageId: id, persistent: true });
    await channel.waitForConfirms();
    return id;
  };

  /** Phát workflow.created như orchestration lúc tạo workflow: data không có trạng thái. */
  const publishCreated = async ({ accountId, projectId, workflowId, version }: Omit<StatusChange, 'toState' | 'id'>) => {
    const id = uuidv7();
    const envelope = {
      id, type: 'workflow.created', schemaVersion: 1, producer: 'orchestration', occurredAt: new Date().toISOString(),
      accountId, ...(projectId ? { projectId } : {}), actor: { type: 'system', component: 'orchestration' },
      aggregate: { type: 'workflow', id: workflowId, version },
      data: { workflowId, workflowType: 'task_execution' },
    };
    channel.publish(EXCHANGE, 'workflow.created', Buffer.from(JSON.stringify(envelope)), { messageId: id, persistent: true });
    await channel.waitForConfirms();
    return id;
  };

  /** Đợi consumer xử lý xong (inbox commit cùng giao dịch với bản sao). */
  const handled = (eventId: string) =>
    vi.waitFor(async () => expect(await t.admin('SELECT 1 FROM app.inbox WHERE event_id = $1', [eventId])).toHaveLength(1), {
      timeout: 10_000, interval: 50,
    });

  const send = async (change: StatusChange) => handled(await publish(change));

  const replica = (workflowId: string) =>
    t.admin('SELECT account_id, project_id, status, source_version::int AS version FROM replica.workflow_state WHERE workflow_id = $1', [workflowId]);

  const setup = async () => {
    const accountId = randomUUID();
    const { id } = await t.createProject(accountId);
    const token = await t.researcher(accountId);
    const headers = () => ({ 'idempotency-key': randomUUID() });
    return {
      accountId,
      id,
      archive: () => t.call('POST', `/projects/${id}/archive`, { token, headers: headers() }),
      remove: () => t.call('DELETE', `/projects/${id}`, { token, headers: headers() }),
      read: async () => (await t.call('GET', `/projects/${id}`, { token })).body,
    };
  };

  it('Workflow Created hoặc Running chặn lưu trữ (PROJ-CRUD-003-AC01, EC19)', async () => {
    for (const toState of ['Created', 'Running', 'Paused', 'Interrupted']) {
      const project = await setup();
      const workflowId = randomUUID();
      await send({ accountId: project.accountId, projectId: project.id, workflowId, version: 2, toState });
      expect(await replica(workflowId)).toEqual([
        { account_id: project.accountId, project_id: project.id, status: toState, version: 2 },
      ]);
      const response = await project.archive();
      expect([response.status, response.body.code], toState).toEqual([409, 'active_workflow_exists']);
      expect(await project.read(), toState).toMatchObject({ status: 'Active', rowVersion: 1, summary: { activeWorkflows: 1 } });
    }
  });

  it('chỉ có workflow.created: chặn cả lưu trữ và xóa (EC19, QC PR #187)', async () => {
    const project = await setup();
    const workflow = { accountId: project.accountId, projectId: project.id, workflowId: randomUUID() };
    // Khác 1: bản sao phải giữ version của aggregate.
    await handled(await publishCreated({ ...workflow, version: 3 }));
    expect(await replica(workflow.workflowId)).toEqual([
      { account_id: project.accountId, project_id: project.id, status: 'Created', version: 3 },
    ]);
    for (const command of [project.archive, project.remove]) {
      const response = await command();
      expect([response.status, response.body.code]).toEqual([409, 'active_workflow_exists']);
    }
    expect(await project.read()).toMatchObject({ status: 'Active', rowVersion: 1, summary: { activeWorkflows: 1 } });
    await send({ ...workflow, version: 4, toState: 'Cancelled' });
    expect((await project.archive()).status).toBe(200);
  });

  it('workflow.created đến muộn: bản sao giữ trạng thái mới hơn (EC19, QC PR #187)', async () => {
    for (const [toState, status] of [['Running', 409], ['Succeeded', 200]] as const) {
      const project = await setup();
      const workflow = { accountId: project.accountId, projectId: project.id, workflowId: randomUUID() };
      await send({ ...workflow, version: 2, toState });
      await handled(await publishCreated({ ...workflow, version: 1 }));
      expect(await replica(workflow.workflowId), toState).toMatchObject([{ status: toState, version: 2 }]);
      expect((await project.archive()).status, toState).toBe(status);
    }
  });

  it('Workflow Waiting for User chặn xóa (PROJ-CRUD-003-AC08, EC19)', async () => {
    const project = await setup();
    const workflow = { accountId: project.accountId, projectId: project.id, workflowId: randomUUID() };
    await send({ ...workflow, version: 2, toState: 'Waiting for User' });
    const response = await project.remove();
    expect([response.status, response.body.code]).toEqual([409, 'active_workflow_exists']);
    await send({ ...workflow, version: 3, toState: 'Cancelled' });
    expect((await project.remove()).status).toBe(200);
  });

  it('workflow đã kết thúc không chặn (EC19)', async () => {
    const project = await setup();
    const other = await setup();
    for (const toState of ['Succeeded', 'Failed', 'Cancelled']) {
      await send({ accountId: project.accountId, projectId: project.id, workflowId: randomUUID(), version: 3, toState });
    }
    // Workflow của project khác không tính.
    await send({ accountId: other.accountId, projectId: other.id, workflowId: randomUUID(), version: 2, toState: 'Running' });
    expect((await project.read()).summary).toMatchObject({ activeWorkflows: 0 });
    expect((await project.archive()).status).toBe(200);
  });

  it('sự kiện trùng và cũ (EC19)', async () => {
    const project = await setup();
    const workflow = { accountId: project.accountId, projectId: project.id, workflowId: randomUUID() };
    const id = await publish({ ...workflow, version: 4, toState: 'Succeeded' });
    await handled(id);
    // Cùng id: inbox bỏ, kể cả khi nội dung khác.
    await publish({ ...workflow, version: 9, toState: 'Running', id });
    // Version cũ đến sau, và version bằng: bản sao giữ nguyên.
    await send({ ...workflow, version: 2, toState: 'Running' });
    await send({ ...workflow, version: 4, toState: 'Running' });
    expect(await replica(workflow.workflowId)).toMatchObject([{ status: 'Succeeded', version: 4 }]);
    expect((await project.archive()).status).toBe(200);
  });

  it('prompt Open không chặn lưu trữ (EC18)', async () => {
    const project = await setup();
    await t.admin(
      `INSERT INTO app.pending_action (account_id, project_id, kind, object_type, object_id, status, created_by)
       VALUES ($1, $2, 'task_review', 'task', $3, 'Open', '{"type":"system","component":"test"}')`,
      [project.accountId, project.id, randomUUID()],
    );
    expect((await project.read()).summary).toEqual({ openPendingActions: 1, activeWorkflows: 0 });
    expect((await project.archive()).status).toBe(200);
  });

  it.each(['Weird', '', 'running', 'toString', `Running${String.fromCharCode(0)}`])('toState lạ %j bị bỏ qua, bản sao giữ Running (QC w4)', async (toState) => {
    const project = await setup();
    const workflow = { accountId: project.accountId, projectId: project.id, workflowId: randomUUID() };
    await send({ ...workflow, version: 2, toState: 'Running' });
    const warn = vi.spyOn(Logger.prototype, 'warn');
    try {
      // Có trong inbox: đã xác nhận, không giao lại.
      const eventId = await publish({ ...workflow, version: 3, toState });
      await handled(eventId);
      // Log chỉ có định danh, không có giá trị nhận được.
      expect(warn.mock.calls).toEqual([[{ event_id: eventId, workflow_id: workflow.workflowId }, expect.stringContaining('bỏ qua')]]);
    } finally {
      warn.mockRestore();
    }
    expect(await replica(workflow.workflowId)).toMatchObject([{ status: 'Running', version: 2 }]);
    const response = await project.archive();
    expect([response.status, response.body.code]).toEqual([409, 'active_workflow_exists']);
    // Sự kiện hợp lệ tiếp theo vẫn được áp.
    await send({ ...workflow, version: 4, toState: 'Succeeded' });
    expect((await project.archive()).status).toBe(200);
  });

  it('workflow.created thiếu projectId: chặn mọi project của tài khoản tới khi biết project (PO chốt 09/12/2026)', async () => {
    const project = await setup();
    const sibling = { accountId: project.accountId, id: (await t.createProject(project.accountId)).id };
    const stranger = await setup();
    const workflowId = randomUUID();
    const warn = vi.spyOn(Logger.prototype, 'warn');
    try {
      const eventId = await publishCreated({ accountId: project.accountId, workflowId, version: 1 });
      await handled(eventId);
      // Log chỉ có định danh.
      expect(warn.mock.calls).toEqual([[{ event_id: eventId, workflow_id: workflowId }, expect.stringContaining('chặn')]]);
    } finally {
      warn.mockRestore();
    }
    expect(await replica(workflowId)).toEqual([
      { account_id: project.accountId, project_id: UNKNOWN_PROJECT_ID, status: 'Created', version: 1 },
    ]);
    for (const command of [project.archive, project.remove]) {
      const response = await command();
      expect([response.status, response.body.code]).toEqual([409, 'active_workflow_exists']);
    }
    expect(await project.read()).toMatchObject({ status: 'Active', rowVersion: 1, summary: { activeWorkflows: 1 } });
    // Tài khoản khác không bị chặn (RLS).
    expect((await stranger.archive()).status).toBe(200);

    // workflow.status_changed đầu tiên ghi project thật: chỉ project đó còn bị chặn.
    await send({ accountId: project.accountId, projectId: sibling.id, workflowId, version: 2, toState: 'Running' });
    expect(await replica(workflowId)).toMatchObject([{ project_id: sibling.id, status: 'Running', version: 2 }]);
    expect((await project.archive()).status).toBe(200);
    const token = await t.researcher(project.accountId);
    const blocked = await t.call('POST', `/projects/${sibling.id}/archive`, { token, headers: { 'idempotency-key': randomUUID() } });
    expect([blocked.status, blocked.body.code]).toEqual([409, 'active_workflow_exists']);
  });

  it('workflow.created thiếu projectId rồi kết thúc: thôi chặn (PO chốt 09/12/2026)', async () => {
    const project = await setup();
    const workflowId = randomUUID();
    await handled(await publishCreated({ accountId: project.accountId, workflowId, version: 1 }));
    expect((await project.archive()).status).toBe(409);
    await send({ accountId: project.accountId, projectId: randomUUID(), workflowId, version: 2, toState: 'Cancelled' });
    expect((await project.archive()).status).toBe(200);
  });

  it('thiếu projectId (EC24)', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    try {
      const accountId = randomUUID();
      for (const change of [{ toState: 'Running' }, { projectId: randomUUID() }]) {
        const workflowId = randomUUID();
        warn.mockClear();
        // Có trong inbox: đã xử lý xong và xác nhận, không giao lại.
        const eventId = await publish({ accountId, workflowId, version: 2, ...change });
        await handled(eventId);
        expect(await replica(workflowId)).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event_id: eventId }), expect.stringContaining('bỏ qua'));
      }
    } finally {
      warn.mockRestore();
    }
    const { messageCount } = await channel.checkQueue('workspace.events');
    expect(messageCount).toBe(0);
  });
});
