// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createLogger, createServiceApp, type ConsumeOutcome, type EventConsumerOptions } from '@sires/platform';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { readMessagingConfig } from '../config/messaging';
import { ACCOUNT_A, ACCOUNT_B, PROJECT, type AuditPostgres, startAuditPostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { manifest } from '../manifest';
import { createAuditConsumer } from './audit-recorded.consumer';
import { auditRecorded, lateBroker, publisher, startBroker, until } from './events.testkit';

const DATABASE = 'sires_audit';
const RUN = '0193a000-0000-7000-8000-0000000000aa';
const DLX = 'audit.dlx';
const DLQ = 'audit.dead';

let pg: AuditPostgres;
let broker: Awaited<ReturnType<typeof startBroker>>;

beforeAll(async () => {
  [pg, broker] = await Promise.all([startAuditPostgres(), startBroker()]);
  await pg.createDatabase(DATABASE);
  await runMigrations(pg.url(DATABASE, 'migrator'));
}, 300_000);
afterAll(async () => { await Promise.allSettled([pg?.stop(), broker?.stop()]); });
beforeEach(async () => { await pg.query(DATABASE, 'TRUNCATE app.audit_event, app.inbox'); });

const stored = (id?: string) => pg.query(DATABASE, `SELECT * FROM app.audit_event ${id ? 'WHERE id = $1' : ''} ORDER BY received_at`, id ? [id] : []);
const inbox = () => pg.query(DATABASE, 'SELECT consumer, event_id, routing_key FROM app.inbox');

describe('nhận', () => {
  const cleanups: Array<() => Promise<unknown>> = [];
  afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

  /** Consumer thật của audit trên vhost riêng, vai trò _system; ghi lại kết quả từng message và dòng log. */
  async function listen(options: { deadLetter?: boolean; onOutcome?: EventConsumerOptions['onOutcome'] } = {}) {
    const amqpUrl = await broker.vhost();
    const out = await publisher(amqpUrl);
    cleanups.push(() => out.close());
    if (options.deadLetter) {
      await out.channel.assertExchange(DLX, 'fanout', { durable: true });
      await out.channel.assertQueue(DLQ, { durable: true });
      await out.channel.bindQueue(DLQ, DLX, '');
    }
    const pool = new Pool({ connectionString: pg.url(DATABASE, 'system') });
    cleanups.push(() => pool.end());
    const outcomes: Array<{ outcome: ConsumeOutcome; id: string | undefined }> = [];
    const logs: string[] = [];
    const config = readMessagingConfig({
      RABBITMQ_URL: amqpUrl,
      ...(options.deadLetter ? {
        RABBITMQ_QUEUE_ARGUMENTS: JSON.stringify({ 'x-queue-type': 'quorum', 'x-dead-letter-exchange': DLX, 'x-delivery-limit': 2 }),
      } : {}),
    });
    const consumer = createAuditConsumer({
      ...config, db: drizzle(pool),
      logger: createLogger({ service: 'audit', level: 'info', destination: { write: (line: string) => { logs.push(line); } } }),
      onOutcome: (outcome, id) => { outcomes.push({ outcome, id }); return options.onOutcome?.(outcome, id); },
    });
    cleanups.push(() => consumer.stop());
    await consumer.start();
    expect(consumer.isConsuming).toBe(true);
    const dead = async (count: number) => {
      const ids: string[] = [];
      await until(async () => {
        const message = await out.channel.get(DLQ, { noAck: true });
        if (message) ids.push(message.properties.messageId as string);
        return ids.length >= count;
      }, `${count} message ở dead-letter`);
      return ids;
    };
    const settled = (count: number) => until(() => outcomes.length >= count, `${count} kết quả`);
    /** Handler từ chối: mọi lần giao của từng message đều lỗi và message được giao lại. */
    const refused = async (ids: string[]) => {
      const failures = (id: string) => outcomes.filter((o) => o.id === id && o.outcome === 'failed').length;
      await until(() => ids.every((id) => failures(id) > 1), 'mỗi message bị từ chối và giao lại');
      expect(outcomes.filter((o) => o.outcome !== 'failed')).toEqual([]);
    };
    return { consumer, publish: out.publish, outcomes, logs, dead, settled, refused };
  }

  it('lưu đủ trường của AuditEvent, có provider và model hoặc vắng cả hai (DBQ-21)', async () => {
    const bus = await listen();
    const agent = auditRecorded({
      projectId: PROJECT, actor: { type: 'agent', agent: 'synthesis', agentRunId: RUN }, action: 'synthesis.created',
      objectType: 'synthesis', objectVersion: 2, fromState: 'Draft', toState: 'Proposed', apr: 'APR-10', summary: 'Tóm tắt',
      provider: 'anthropic', model: 'model-x', correlationId: '0af7651916cd43dd8448eb211c80319c', at: '2026-12-01T10:00:00.123456Z',
    }, { producer: 'research' });
    const researcher = auditRecorded();
    await bus.publish(agent);
    await bus.publish(researcher);
    await bus.settled(2);
    expect((await stored(agent.id))[0]).toMatchObject({
      account_id: ACCOUNT_A, project_id: PROJECT, source_service: 'research', actor_type: 'agent',
      actor: { type: 'agent', agent: 'synthesis', agentRunId: RUN }, action: 'synthesis.created', object_type: 'synthesis',
      object_id: agent.data['objectId'], object_version: 2, from_state: 'Draft', to_state: 'Proposed', apr: 'APR-10',
      summary: 'Tóm tắt', provider: 'anthropic', model: 'model-x', correlation_id: '0af7651916cd43dd8448eb211c80319c',
    });
    expect(await pg.query(DATABASE, "SELECT at = '2026-12-01T10:00:00.123456Z' AS exact FROM app.audit_event WHERE id = $1", [agent.id]))
      .toEqual([{ exact: true }]);
    expect((await stored(researcher.id))[0]).toMatchObject({
      project_id: null, source_service: 'library', object_version: null, from_state: null, to_state: null, apr: null,
      summary: null, provider: null, model: null, correlation_id: null,
    });
  });

  it('trùng id chỉ một dòng (PID-00045-AC01, EC01)', async () => {
    const bus = await listen();
    const event = auditRecorded();
    await Promise.all([bus.publish(event), bus.publish(event)]);
    await bus.settled(2);
    await bus.publish(event);
    await bus.settled(3);
    expect(bus.outcomes.map((o) => o.outcome).sort()).toEqual(['applied', 'duplicate', 'duplicate']);
    expect(await stored()).toHaveLength(1);
    expect(await inbox()).toEqual([{ consumer: 'audit', event_id: event.id, routing_key: 'audit.recorded' }]);
  });

  it('cùng id nội dung khác giữ bản đầu (EC02)', async () => {
    const bus = await listen();
    const first = auditRecorded({ summary: 'bản đầu' });
    await bus.publish(first);
    await bus.settled(1);
    const [before] = await stored(first.id);
    const changed = auditRecorded({ ...first.data, summary: 'bản sau', action: 'reference.revoked' });
    await bus.publish(changed);
    await bus.settled(2);
    // Dòng inbox đã bị dọn sau 7 ngày: ON CONFLICT (id) vẫn giữ bản đầu.
    await pg.query(DATABASE, 'DELETE FROM app.inbox');
    await bus.publish(changed);
    await bus.settled(3);
    expect(bus.outcomes.map((o) => o.outcome)).toEqual(['applied', 'duplicate', 'applied']);
    expect(await stored()).toEqual([before]);
  });

  it('lệch thứ tự (EC03)', async () => {
    const bus = await listen();
    const objectId = RUN;
    const late = auditRecorded({ objectId, at: '2026-12-02T00:00:00.000Z' });
    const early = auditRecorded({ objectId, at: '2026-12-01T00:00:00.000Z' });
    await bus.publish(late);
    await bus.settled(1);
    await bus.publish(early);
    await bus.settled(2);
    expect((await stored()).map((row) => [row.id, row.at.toISOString()]))
      .toEqual([[late.id, '2026-12-02T00:00:00.000Z'], [early.id, '2026-12-01T00:00:00.000Z']]);
  });

  // Phần "vào dead-letter": EventConsumer trả message bằng nack, RabbitMQ 4.4 không tính nack vào x-delivery-limit nên
  // message được giao lại không dừng (report.md mục 6). Audit kiểm phần của mình: không lưu, rollback, giao lại, log.
  it.todo('thiếu actor vào dead-letter (EC04)');
  it.todo('dữ liệu không khớp vỏ vào dead-letter (EC06)');

  it('thiếu actor không lưu, được giao lại (EC04)', async () => {
    const bus = await listen();
    const actors: unknown[] = [
      undefined,
      { type: 'researcher' },
      { type: 'agent', agentRunId: RUN },
      { type: 'agent', agent: 'synthesis' },
      { type: 'agent', agent: 'analysis', agentRunId: RUN },
      { type: 'system' },
    ];
    const events = actors.map((actor) => auditRecorded({ actor: actor as never }));
    for (const event of events) await bus.publish(event);
    await bus.refused(events.map((event) => event.id));
    for (const { id } of events) {
      expect(bus.logs.some((line) => line.includes(id) && line.includes('actor'))).toBe(true);
    }
    expect(await stored()).toEqual([]);
    expect(await inbox()).toEqual([]);
  });

  it('vỏ sai không lưu (EC05)', async () => {
    const bus = await listen({ deadLetter: true });
    const event = auditRecorded({}, { aggregate: undefined });
    await bus.publish(event);
    expect(await bus.dead(1)).toEqual([event.id]);
    expect(bus.outcomes).toEqual([{ outcome: 'rejected', id: event.id }]);
    expect(await stored()).toEqual([]);
    expect(await inbox()).toEqual([]);
  });

  it('dữ liệu không khớp vỏ (EC06)', async () => {
    const bus = await listen();
    const other = '0193a000-0000-7000-8000-0000000000ff';
    const events = [
      auditRecorded({}, { id: other }),
      auditRecorded({}, { accountId: ACCOUNT_B }),
      auditRecorded({ projectId: PROJECT }, { projectId: other }),
      auditRecorded({ projectId: PROJECT }, { projectId: undefined }),
      auditRecorded({}, { projectId: PROJECT }),
    ];
    for (const event of events) await bus.publish(event);
    await bus.refused(events.map((event) => event.id));
    expect(await stored()).toEqual([]);
    expect(await inbox()).toEqual([]);
  });

  it('bỏ category và trường lạ của nguồn (EC07, CTX-AUDIT-001-AC03)', async () => {
    const bus = await listen();
    const marker = 'chuoi-thu-dang-key';
    const event = auditRecorded({
      category: 'approval', apiKey: marker, actor: { type: 'researcher', accountId: ACCOUNT_A, apiKey: marker } as never,
      action: 'provider_connection.key_changed', objectType: 'provider_connection',
    });
    await bus.publish(event);
    await bus.settled(1);
    const [row] = await stored(event.id);
    expect(row).toMatchObject({ object_type: 'provider_connection', actor: { type: 'researcher', accountId: ACCOUNT_A } });
    expect(row).not.toHaveProperty('category');
    expect(JSON.stringify(row)).not.toContain(marker);
  });

  it('summary dài bị cắt (EC08)', async () => {
    const bus = await listen();
    // Ký tự ngoài BMP: 1 code point, 2 đơn vị UTF-16; length() của PostgreSQL đếm code point.
    const long = auditRecorded({ summary: '😀'.repeat(2001) });
    const exact = auditRecorded({ summary: '😀'.repeat(2000) });
    await bus.publish(long);
    await bus.publish(exact);
    await bus.settled(2);
    for (const { id } of [long, exact]) expect((await stored(id))[0].summary).toBe('😀'.repeat(2000));
  });

  it('không log payload (EC09, CTX-AUDIT-001-AC03)', async () => {
    const marker = 'noi dung rieng';
    let failures = 0;
    const bus = await listen({
      onOutcome: async (outcome) => {
        if (outcome === 'failed' && ++failures === 1) await pg.query(DATABASE, 'GRANT INSERT ON app.audit_event TO sires_audit_system');
      },
    });
    // Ghi database lỗi: thông báo của Drizzle mang cả tham số câu lệnh, không được ra log.
    await pg.query(DATABASE, 'REVOKE INSERT ON app.audit_event FROM sires_audit_system');
    const event = auditRecorded({ summary: marker, extra: marker });
    await bus.publish(event);
    await until(() => bus.outcomes.some((o) => o.outcome === 'applied'), 'ghi được sau khi có quyền lại');
    expect((await stored(event.id))[0].summary).toBe(marker);
    expect(bus.logs.join('')).toContain('42501');

    const strict = await listen();
    const invalid = [
      auditRecorded({ summary: marker, action: 7 as never, [marker]: marker }),
      auditRecorded({ summary: marker, apr: marker as never }),
      auditRecorded({ summary: marker, provider: marker as never, model: marker }),
      auditRecorded({ summary: marker, model: marker }),
      auditRecorded({ summary: marker }, { accountId: ACCOUNT_B }),
    ];
    for (const message of invalid) await strict.publish(message);
    await strict.refused(invalid.map((message) => message.id));
    for (const { id } of invalid) expect(strict.logs.some((line) => line.includes(id))).toBe(true);
    expect([...bus.logs, ...strict.logs].join('')).not.toContain(marker);
  });

  it('lỗi một lần rồi giao lại (EC10)', async () => {
    const bus = await listen({
      onOutcome: async (outcome) => {
        if (outcome === 'failed') await pg.query(DATABASE, 'GRANT INSERT ON app.audit_event TO sires_audit_system');
      },
    });
    await pg.query(DATABASE, 'REVOKE INSERT ON app.audit_event FROM sires_audit_system');
    const event = auditRecorded();
    await bus.publish(event);
    await until(() => bus.outcomes.some((o) => o.outcome === 'applied'), 'giao lại rồi ghi được');
    expect(bus.outcomes[0].outcome).toBe('failed');
    expect(await stored()).toHaveLength(1);
    expect(await inbox()).toHaveLength(1);
  });

  it('khởi động khi chưa có broker (EC11)', async () => {
    const amqpUrl = await broker.vhost();
    const late = await lateBroker(amqpUrl);
    cleanups.push(() => late.close());
    vi.stubEnv('DATABASE_APP_URL', pg.url(DATABASE, 'app'));
    vi.stubEnv('DATABASE_SYSTEM_URL', pg.url(DATABASE, 'system'));
    vi.stubEnv('RABBITMQ_URL', late.url);
    cleanups.push(async () => { vi.unstubAllEnvs(); });
    const app = await createServiceApp(AppModule, manifest, { logDestination: { write: () => undefined } });
    cleanups.push(() => app.close());
    await app.listen(0, '127.0.0.1');
    const health = await fetch(`${await app.getUrl()}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ service: 'audit', status: 'ok' });

    await late.open();
    const out = await publisher(amqpUrl);
    cleanups.push(() => out.close());
    // Queue có khi consumer nối được; checkQueue trên queue chưa có sẽ đóng kênh, nên đăng lại tới khi có dòng.
    const event = auditRecorded();
    await until(async () => { await out.publish(event); return (await stored(event.id)).length === 1; }, 'nhận sau khi broker lên', 40_000);
  });

  it('không nhận account.created (EC12, H1)', async () => {
    const bus = await listen();
    expect(bus.consumer.queue).toBe('audit.events');
    expect(bus.consumer.routingKeys).toEqual(['audit.recorded']);
    const account = auditRecorded({}, { type: 'account.created' });
    const event = auditRecorded();
    await bus.publish(account, 'account.created');
    await bus.publish(event);
    await bus.settled(1);
    expect(bus.outcomes).toEqual([{ outcome: 'applied', id: event.id }]);
    expect((await stored()).map((row) => row.id)).toEqual([event.id]);
  });
});