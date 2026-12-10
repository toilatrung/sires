// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Sự kiện của project tới RabbitMQ qua OutboxRelay (PID-00044 S06, EC16): ứng dụng thật, PostgreSQL và RabbitMQ thật (cần
// Docker). Test đầu chạy AppModule để kiểm phần nối relay; các test sau tự chạy từng lượt relay.

import { randomUUID } from 'node:crypto';
import { createServiceApp, eventEnvelopeSchema, OutboxRelay } from '@sires/platform';
import { startRabbitMq, type StartedRabbitMq } from '@sires/testing';
import { type Channel, type ChannelModel, connect } from 'amqplib';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { manifest } from '../manifest';
import { type ProjectsApp, startProjectsApp } from './projects.testkit';

vi.hoisted(() => {
  process.env.SERVICE_AUTH_DEV_SEED = 'workspace-events-test-seed';
});

const EXCHANGE = 'sires.events';

describe('sự kiện của project tới RabbitMQ (PID-00044 S06)', () => {
  let t: ProjectsApp;
  let rabbit: StartedRabbitMq;
  let connection: ChannelModel;
  let channel: Channel;
  let pool: Pool;
  let relay: OutboxRelay;

  beforeAll(async () => {
    [t, rabbit] = await Promise.all([startProjectsApp(), startRabbitMq()]);
    connection = await connect(rabbit.amqpUrl);
    channel = await connection.createChannel();
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true, autoDelete: false });
    pool = new Pool({ connectionString: t.pg.url(t.database, 'system') });
    const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
    relay = new OutboxRelay({ db: drizzle(pool), amqpUrl: rabbit.amqpUrl, service: 'workspace', logger });
  });

  afterAll(async () => {
    await relay?.stop();
    await pool?.end();
    await connection?.close();
    await Promise.all([t?.stop(), rabbit?.stop()]);
  });

  const bindQueue = async (pattern = '#', options: { maxLength?: number; arguments?: Record<string, unknown> } = {}) => {
    const { queue } = await channel.assertQueue('', { exclusive: true, ...options });
    await channel.bindQueue(queue, EXCHANGE, pattern);
    return queue;
  };

  /** Mọi message đang có trong queue, đúng thứ tự. */
  const drain = async (queue: string) => {
    const messages: { routingKey: string; messageId: unknown; body: Record<string, unknown> }[] = [];
    for (let message = await channel.get(queue, { noAck: true }); message; message = await channel.get(queue, { noAck: true })) {
      messages.push({
        routingKey: message.fields.routingKey,
        messageId: message.properties.messageId,
        body: JSON.parse(message.content.toString('utf8')) as Record<string, unknown>,
      });
    }
    return messages;
  };

  const unpublished = async (accountId: string) => {
    const [row] = await t.admin<{ count: number }>(
      'SELECT count(*)::int AS count FROM app.outbox WHERE account_id = $1 AND published_at IS NULL',
      [accountId],
    );
    return row?.count;
  };

  it('workspace tự chạy relay khi khởi động và dừng khi tắt (S06)', async () => {
    const queue = await bindQueue('project.lifecycle_changed.*');
    const accountId = randomUUID();
    await t.createProject(accountId);
    vi.stubEnv('RABBITMQ_URL', rabbit.amqpUrl);
    const app = await createServiceApp(AppModule, manifest, { logDestination: { write: () => undefined } });
    try {
      await app.init();
      await vi.waitFor(async () => expect(await unpublished(accountId)).toBe(0), { timeout: 15_000, interval: 100 });
    } finally {
      await app.close();
    }
    expect((await drain(queue)).map((message) => message.routingKey)).toEqual(['project.lifecycle_changed.created']);
    // Đã trả lease: relay khác chạy được ngay.
    expect(await relay.runOnce()).toMatchObject({ leader: true });
  });

  it('routing key và envelope (EC16)', async () => {
    const queue = await bindQueue();
    const accountId = randomUUID();
    const token = await t.researcher(accountId);
    const headers = () => ({ 'idempotency-key': randomUUID() });
    const { id } = await t.createProject(accountId);
    const responses = [
      await t.call('POST', `/projects/${id}/archive`, { token, headers: headers() }),
      await t.call('POST', `/projects/${id}/unarchive`, { token }),
      await t.call('DELETE', `/projects/${id}`, { token, headers: headers() }),
      await t.call('POST', `/projects/${id}/restore`, { token }),
      await t.call('POST', `/projects/${id}/context-versions`, { token, headers: headers(), body: { researchQuestion: 'Q2' } }),
    ];
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 201]);
    expect(await relay.runOnce()).toMatchObject({ leader: true, failed: 0 });
    expect(await unpublished(accountId)).toBe(0);

    const messages = (await drain(queue)).filter((message) => message.body['accountId'] === accountId);
    for (const message of messages) {
      const envelope = eventEnvelopeSchema.parse(message.body);
      expect(envelope).toMatchObject({ id: message.messageId, producer: 'workspace', accountId });
    }
    const events = messages.filter((message) => message.body['type'] !== 'audit.recorded');
    expect(events.map((message) => [message.routingKey, (message.body['aggregate'] as { version: number }).version])).toEqual([
      ['project.lifecycle_changed.created', 1],
      ['research_context.versioned', 1],
      ['project.lifecycle_changed.archived', 2],
      ['project.lifecycle_changed.unarchived', 3],
      ['project.lifecycle_changed.deleted', 4],
      ['project.lifecycle_changed.restored', 5],
      ['research_context.versioned', 1],
    ]);
    expect(events.every((message) => message.body['projectId'] === id)).toBe(true);
    expect(messages).toHaveLength(events.length + 6);
  });

  it('rollback không để lại outbox (EC16)', async () => {
    const accountId = randomUUID();
    const token = await t.researcher(accountId);
    const { id } = await t.createProject(accountId);
    const before = await t.outbox(accountId);
    // Audit Event ghi sau sự kiện: làm nó hỏng thì sự kiện đã ghi trong giao dịch cũng phải mất.
    await t.admin("ALTER TABLE app.outbox ADD CONSTRAINT fail_audit CHECK (kind <> 'audit') NOT VALID");
    try {
      const response = await t.call('POST', `/projects/${id}/archive`, { token, headers: { 'idempotency-key': randomUUID() } });
      expect(response.status).toBe(500);
    } finally {
      await t.admin('ALTER TABLE app.outbox DROP CONSTRAINT fail_audit');
    }
    expect(await t.outbox(accountId)).toEqual(before);
    expect((await t.call('GET', `/projects/${id}`, { token })).body).toMatchObject({ status: 'Active', rowVersion: 1 });
  });

  it('relay chỉ đánh dấu khi broker xác nhận (EC16)', async () => {
    await relay.runOnce();
    // Queue đầy từ chối message: broker trả nack cho relay.
    const full = await bindQueue('#', { maxLength: 1, arguments: { 'x-overflow': 'reject-publish' } });
    channel.sendToQueue(full, Buffer.from('{}'));
    await vi.waitFor(async () => expect((await channel.checkQueue(full)).messageCount).toBe(1));
    const accountId = randomUUID();
    await t.createProject(accountId);
    expect(await relay.runOnce()).toEqual({ leader: true, published: 0, failed: 3 });
    expect(await unpublished(accountId)).toBe(3);

    await channel.deleteQueue(full);
    expect(await relay.runOnce()).toEqual({ leader: true, published: 3, failed: 0 });
    expect(await unpublished(accountId)).toBe(0);
  });
});
