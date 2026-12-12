// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import {
  createLogger, createServiceApp, deriveDevServiceKeys, issueAgentRunToken, issueServiceToken, uuidv7,
  type AuditEvent, type ConsumeOutcome, type EventConsumerOptions, type EventEnvelope, type ServiceName,
} from '@sires/platform';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect as connectSocket } from 'node:net';
import { inspect } from 'node:util';
import { AppModule } from '../app.module';
import { AUDIT_DATABASE_CONFIG, readDatabaseConfig } from '../config/database';
import { AUDIT_MESSAGING_CONFIG, readMessagingConfig } from '../config/messaging';
import { ACCOUNT_A, ACCOUNT_B, PROJECT, type AuditPostgres, startAuditPostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { manifest } from '../manifest';
import { AUDIT_CATEGORY_TABLE, auditCategoryTable, type AuditCategoryTable } from './audit-category';
import { auditEventQuerySchema } from './audit-events.query';
import { AuditEventsService } from './audit-events.service';
import { auditRecordedHandler, createAuditConsumer } from './audit-recorded.consumer';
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

  /** _system mất quyền INSERT tới lần xử lý lỗi đầu tiên; cấp lại đúng một lần và chờ xong trước khi hết ca. */
  async function failingInserts() {
    let restored: Promise<unknown> | undefined;
    const restore = () => (restored ??= pg.query(DATABASE, 'GRANT INSERT ON app.audit_event TO sires_audit_system'));
    await pg.query(DATABASE, 'REVOKE INSERT ON app.audit_event FROM sires_audit_system');
    cleanups.push(restore);
    return { restoreOnFailure: (outcome: ConsumeOutcome) => { if (outcome === 'failed') void restore(); } };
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

  // Lỗi handler: EventConsumer trả message bằng reject, được tính vào x-delivery-limit của quorum queue (PR #188), nên
  // message luôn lỗi vào dead-letter sau đủ số lần giao; không lưu, không có dòng inbox.
  it('thiếu actor vào dead-letter (EC04)', async () => {
    const bus = await listen({ deadLetter: true });
    const events = [auditRecorded({ actor: undefined as never }), auditRecorded({ actor: { type: 'agent', agent: 'synthesis' } as never })];
    for (const event of events) await bus.publish(event);
    expect((await bus.dead(2)).sort()).toEqual(events.map((event) => event.id).sort());
    expect(bus.outcomes.filter((o) => o.outcome !== 'failed')).toEqual([]);
    for (const { id } of events) expect(bus.outcomes.filter((o) => o.id === id).length).toBeGreaterThan(1);
    expect(await stored()).toEqual([]);
    expect(await inbox()).toEqual([]);
  });

  it('dữ liệu không khớp vỏ vào dead-letter (EC06)', async () => {
    const bus = await listen({ deadLetter: true });
    const event = auditRecorded({}, { accountId: ACCOUNT_B });
    const good = auditRecorded();
    await bus.publish(event);
    await bus.publish(good);
    expect(await bus.dead(1)).toEqual([event.id]);
    // Vào dead-letter theo x-delivery-limit: được giao lại trước, mọi lần đều lỗi handler (QC w4 LOW-1).
    const tries = bus.outcomes.filter((o) => o.id === event.id);
    expect(tries.length).toBeGreaterThan(1);
    expect(tries.every((o) => o.outcome === 'failed')).toBe(true);
    // Message tốt phía sau vẫn được lưu.
    await until(() => bus.outcomes.some((o) => o.id === good.id && o.outcome === 'applied'), 'message tốt được lưu');
    expect((await stored()).map((row) => row.id)).toEqual([good.id]);
  });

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

  it('giá trị PostgreSQL không lưu được: từ chối ở schema, log nêu trường, không có payload (EC04, EC09, QC Lần 1 G1)', async () => {
    const marker = 'noi dung rieng';
    const nul = marker + String.fromCharCode(0);
    const cases: Array<[string, Record<string, unknown>]> = [
      ...['summary', 'action', 'objectType', 'fromState', 'toState', 'correlationId'].map((field): [string, Record<string, unknown>] => [field, { [field]: nul }]),
      ['model', { provider: 'openai', model: nul }],
      ['actor.component', { actor: { type: 'system', component: nul } }],
      ['actor.component', { actor: { type: 'system', component: marker + String.fromCharCode(0xd800) } }],
      ['objectVersion', { objectVersion: 2_147_483_648 }],
      ['at', { at: '2026-12-01T10:00:00+18:00' }],
      ['at', { at: '2026-12-01T10:00:00-16:00' }],
      ['at', { at: '0000-01-01T00:00:00Z' }],
      // Năm tính sau khi đổi sang UTC: 10000 và 1 TCN (QC Lần 2 G3).
      ['at', { at: '9999-12-31T23:59:59-15:59' }],
      ['at', { at: '0001-01-01T00:00:00+15:59' }],
    ];
    // Queue classic: message lỗi được giao lại mãi và chiếm chỗ trong prefetch 10: mỗi nhóm nhỏ một queue.
    for (let start = 0; start < cases.length; start += 5) {
      const group = cases.slice(start, start + 5).map(([field, data]) => ({ field, event: auditRecorded(data, { occurredAt: '2026-12-01T10:00:00Z' }) }));
      const bus = await listen();
      for (const { event } of group) await bus.publish(event);
      await bus.refused(group.map(({ event }) => event.id));
      await bus.consumer.stop();
      for (const { field, event } of group) {
        expect(bus.logs.find((entry) => entry.includes(event.id)), field).toContain(`data sai AuditEvent ở ${field}"`);
      }
      expect(bus.logs.join('')).not.toContain(marker);
    }
    expect(await stored()).toEqual([]);
  });

  it('giá trị ở biên vẫn được lưu (QC Lần 1 G1)', async () => {
    const bus = await listen();
    const events = [
      auditRecorded({ objectVersion: 2_147_483_647, at: '2026-12-01T10:00:00+15:59' }),
      auditRecorded({ at: '2026-12-01T10:00:00-15:59' }),
      auditRecorded({ at: '0001-01-01T00:00:00Z' }),
      // Quá sáu chữ số thập phân: không làm tròn lên năm 10000.
      auditRecorded({ at: '9999-12-31T23:59:59.9999999Z' }),
    ];
    for (const event of events) await bus.publish(event);
    await bus.settled(4);
    expect(bus.outcomes.map((o) => o.outcome)).toEqual(['applied', 'applied', 'applied', 'applied']);
    const years = await pg.query(DATABASE, "SELECT extract(year FROM at AT TIME ZONE 'UTC')::int AS year FROM app.audit_event ORDER BY at");
    expect(years.map((row) => row.year)).toEqual([1, 2026, 2026, 9999]);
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
    // Ghi database lỗi: thông báo của Drizzle mang cả tham số câu lệnh, không được ra log.
    const database = await failingInserts();
    const bus = await listen({ onOutcome: database.restoreOnFailure });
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

  it.each(['40001', '40P01'])('lỗi ghi database giữ code %s và severity, không mang câu lệnh, tham số hay cause (EC09, NFR-OBS-002)', async (code) => {
    const marker = 'noi dung rieng';
    // Lỗi thật của PostgreSQL; thông báo và detail cũng mang nội dung của dòng.
    cleanups.push(() => pg.query(DATABASE, 'DROP FUNCTION IF EXISTS app.test_conflict() CASCADE'));
    await pg.query(DATABASE, `CREATE FUNCTION app.test_conflict() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'tranh chấp %', NEW.summary USING ERRCODE = '${code}', DETAIL = NEW.summary; END $$`);
    await pg.query(DATABASE, 'CREATE TRIGGER test_conflict BEFORE INSERT ON app.audit_event FOR EACH ROW EXECUTE FUNCTION app.test_conflict()');
    const pool = new Pool({ connectionString: pg.url(DATABASE, 'system') });
    cleanups.push(() => pool.end());
    const event = auditRecorded({ summary: marker });
    const delivery = { routingKey: 'audit.recorded', redelivered: false };
    const error: unknown = await drizzle(pool).transaction((tx) => auditRecordedHandler.handle(event, tx, delivery))
      .then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    // EventConsumer nhận ra tranh chấp qua hai trường này.
    expect(error).toMatchObject({ code, severity: 'ERROR' });
    expect(Object.getOwnPropertyNames(error).sort()).toEqual(['code', 'message', 'severity', 'stack']);
    expect(inspect(error, { showHidden: true, depth: null })).not.toContain(marker);
  });

  it('lỗi một lần rồi giao lại (EC10)', async () => {
    const database = await failingInserts();
    const bus = await listen({ onOutcome: database.restoreOnFailure });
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

  it('service dừng thì consumer rời queue (QC Lần 1 G4)', async () => {
    const amqpUrl = await broker.vhost();
    vi.stubEnv('DATABASE_APP_URL', pg.url(DATABASE, 'app'));
    vi.stubEnv('DATABASE_SYSTEM_URL', pg.url(DATABASE, 'system'));
    vi.stubEnv('RABBITMQ_URL', amqpUrl);
    cleanups.push(async () => { vi.unstubAllEnvs(); });
    const out = await publisher(amqpUrl);
    cleanups.push(() => out.close());
    await out.channel.assertQueue('audit.events', { durable: true });
    const consumers = async () => (await out.channel.checkQueue('audit.events')).consumerCount;
    const app = await createServiceApp(AppModule, manifest, { logDestination: { write: () => undefined } });
    let closed = false;
    cleanups.push(async () => { if (!closed) await app.close(); });
    await app.init();
    await until(async () => (await consumers()) === 1, 'consumer nối vào queue');
    await app.close();
    closed = true;
    expect(await consumers()).toBe(0);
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

interface Page { items: AuditEvent[]; nextCursor: string | null }

/** Ghi thẳng bằng vai trò _system: cần `at` cũ hoặc nhiều dòng; các ca AC đi qua consumer. */
async function seed(events: Array<Partial<AuditEvent>>): Promise<string[]> {
  const ids: string[] = [];
  await pg.asRole(DATABASE, 'system', undefined, async (client) => {
    for (const event of events) {
      const id = event.id ?? uuidv7();
      ids.push(id);
      await client.query(`INSERT INTO app.audit_event (id, account_id, project_id, source_service, actor, action, object_type, object_id, apr, at)
        VALUES ($1, $2, $3, 'library', $4::jsonb, $5, $6, $7, $8, $9)`, [
        id, event.accountId ?? ACCOUNT_A, event.projectId ?? null,
        JSON.stringify(event.actor ?? { type: 'researcher', accountId: event.accountId ?? ACCOUNT_A }),
        event.action ?? 'reference.updated', event.objectType ?? 'reference', event.objectId ?? RUN, event.apr ?? null,
        event.at ?? new Date().toISOString(),
      ]);
    }
  });
  return ids;
}

describe('api', () => {
  const keys = deriveDevServiceKeys(process.env['SERVICE_AUTH_DEV_SEED'] as string);
  const ME = '/me/audit-events';
  const ofProject = (projectId: string) => `/projects/${projectId}/audit-events`;
  let app: Awaited<ReturnType<typeof createServiceApp>>;
  let out: Awaited<ReturnType<typeof publisher>>;

  beforeAll(async () => {
    const amqpUrl = await broker.vhost();
    vi.stubEnv('DATABASE_APP_URL', pg.url(DATABASE, 'app'));
    vi.stubEnv('DATABASE_SYSTEM_URL', pg.url(DATABASE, 'system'));
    vi.stubEnv('RABBITMQ_URL', amqpUrl);
    app = await createServiceApp(AppModule, manifest, { logDestination: { write: () => undefined } });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    out = await publisher(amqpUrl);
    // start() không chờ broker: khai trước cùng queue và binding để message đăng sớm không mất.
    await out.channel.assertQueue('audit.events', { durable: true });
    await out.channel.bindQueue('audit.events', 'sires.events', 'audit.recorded');
  });
  afterAll(async () => {
    await out?.close();
    await app?.close();
    vi.unstubAllEnvs();
  });

  const gatewayToken = (accountId = ACCOUNT_A, service: ServiceName = 'gateway', audience: ServiceName = 'audit') =>
    issueServiceToken(keys.signer(service), { audience, accountId, actor: { type: 'researcher', accountId } });
  async function request(url: string, options: { method?: 'GET' | 'PUT' | 'PATCH' | 'POST' | 'DELETE'; token?: string | null; query?: Record<string, string> } = {}) {
    const token = options.token === undefined ? await gatewayToken() : options.token;
    return app.inject({ method: options.method ?? 'GET', url, query: options.query, headers: token ? { authorization: `Bearer ${token}` } : {} });
  }
  async function list(url: string, query: Record<string, string> = {}, accountId = ACCOUNT_A): Promise<Page> {
    const response = await request(url, { query, token: await gatewayToken(accountId) });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as Page;
  }
  async function record(event: EventEnvelope) {
    await out.publish(event);
    await until(async () => (await stored(event.id)).length === 1, 'sự kiện được lưu');
  }

  it('/me trả sự kiện duyệt reference (CTX-AUDIT-001-AC01)', async () => {
    const event = auditRecorded({ apr: 'APR-04', at: '2026-12-01T08:30:00.250Z' });
    await record(event);
    const page = await list(ME);
    // Đúng các trường nguồn gửi cộng nhóm audit gán: không source_service, không trường rỗng.
    expect(page).toEqual({ items: [{ ...event.data, category: 'approval' }], nextCursor: null });
    expect(page.items[0]).toMatchObject({ actor: { type: 'researcher', accountId: ACCOUNT_A }, apr: 'APR-04', at: '2026-12-01T08:30:00.250Z' });
  });

  it('actor agent kèm agentRunId (CTX-AUDIT-001-AC02)', async () => {
    const event = auditRecorded({
      projectId: PROJECT, actor: { type: 'agent', agent: 'synthesis', agentRunId: RUN }, provider: 'openai', model: 'model-x',
    });
    await record(event);
    const { items } = await list(ofProject(PROJECT));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ projectId: PROJECT, actor: { type: 'agent', agent: 'synthesis', agentRunId: RUN }, provider: 'openai', model: 'model-x' });
  });

  it('sự kiện Provider Connection không chứa key (CTX-AUDIT-001-AC03)', async () => {
    const marker = 'chuoi-thu-dang-key';
    const expected = auditRecorded({ objectType: 'provider_connection', action: 'provider_connection.key_changed' }).data;
    await record(auditRecorded({ ...expected, apiKey: marker }));
    const response = await request(ME);
    expect(response.json()).toEqual({ items: [expected], nextCursor: null });
    expect(response.body).not.toContain(marker);
  });

  it('thu hồi Reference có Trusted → Revoked và lý do (DATA-AUDIT-001-AC01)', async () => {
    const objectId = uuidv7();
    await record(auditRecorded({ objectId, action: 'reference.revoked', fromState: 'Trusted', toState: 'Revoked', summary: 'Lý do: bài đã bị rút' }));
    await seed([{ objectType: 'reference' }, { objectType: 'provider_connection', objectId }]);
    const { items } = await list(ME, { objectType: 'reference', objectId });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ actor: { type: 'researcher' }, fromState: 'Trusted', toState: 'Revoked', summary: 'Lý do: bài đã bị rút' });
  });

  it('không sửa xóa qua API (PID-00045-AC02, CTX-AUDIT-001-AC04, EC20)', async () => {
    await seed([{}, { projectId: PROJECT }]);
    const before = await stored();
    for (const url of [ME, ofProject(PROJECT)]) {
      for (const method of ['PUT', 'PATCH', 'POST', 'DELETE'] as const) {
        const response = await request(url, { method });
        expect(response.statusCode, `${method} ${url}`).toBe(405);
        expect(response.headers['content-type']).toContain('application/problem+json');
        expect(response.json()).toMatchObject({ code: 'method_not_allowed', status: 405 });
      }
    }
    expect(await stored()).toEqual(before);
  });

  it('method ghi trả 405 dù body hay content-type thế nào; thiếu token vẫn 401 (EC20, QC Lần 1 G2)', async () => {
    const bodies: Array<[Record<string, string>, string | undefined]> = [
      [{ 'content-type': 'application/merge-patch+json' }, '{"summary":"x"}'],
      [{ 'content-type': 'application/json' }, '{hỏng'],
      [{ 'content-type': 'application/json' }, undefined],
      [{ 'content-type': 'application/json' }, '{}'],
      [{ 'content-type': 'text/csv' }, 'a,b'],
    ];
    const token = await gatewayToken();
    for (const url of [ME, ofProject(PROJECT)]) {
      for (const method of ['PUT', 'PATCH', 'POST', 'DELETE'] as const) {
        for (const [headers, payload] of bodies) {
          const response = await app.inject({ method, url, headers: { ...headers, authorization: `Bearer ${token}` }, payload });
          expect([response.statusCode, (response.json() as { code: string }).code], `${method} ${url} ${JSON.stringify(headers)} ${payload}`)
            .toEqual([405, 'method_not_allowed']);
        }
        const streamed = await app.inject({ method, url, headers: { 'transfer-encoding': 'chunked', authorization: `Bearer ${token}` }, payload: '{"a":1}' });
        expect(streamed.statusCode, `${method} ${url} chunked`).toBe(405);
        const anonymous = await app.inject({ method, url, headers: { 'content-type': 'application/json' }, payload: '{hỏng' });
        expect(anonymous.statusCode).toBe(401);
      }
    }
  });

  it('method ghi có body lớn: trả 405 rồi đóng kết nối, không nhận hết body; request không body giữ kết nối (QC Lần 2 G1)', async () => {
    await app.listen(0, '127.0.0.1');
    const port = Number(new URL(await app.getUrl()).port);
    const token = await gatewayToken();
    /** Gửi đầu request rồi đẩy body tới khi đủ `size` hoặc server đóng; trả phản hồi và số byte đã đi. */
    const send = (method: string, framing: string, size: number) => new Promise<{ response: string; sent: number; closed: boolean }>((resolve) => {
      const socket = connectSocket(port, '127.0.0.1');
      const chunk = Buffer.alloc(64 * 1024, 120);
      const piece = framing.includes('chunked') ? Buffer.concat([Buffer.from('10000\r\n'), chunk, Buffer.from('\r\n')]) : chunk;
      let response = '';
      let queued = 0;
      let closed = false;
      const done = () => resolve({ response, sent: socket.bytesWritten - socket.writableLength, closed });
      const pump = () => {
        while (!closed && queued < size) { queued += chunk.length; if (!socket.write(piece)) { socket.once('drain', pump); return; } }
        // Server nhận hết mà không đóng: trả kết quả để ca lỗi ngay, không chờ hết giờ.
        if (!closed && size > 0) setTimeout(() => { done(); socket.destroy(); }, 1_000);
      };
      socket.on('data', (data) => { response += data.toString(); if (size === 0) setTimeout(() => { done(); socket.destroy(); }, 300); });
      socket.on('error', () => undefined).on('close', () => { closed = true; done(); });
      socket.write(`${method} ${ME} HTTP/1.1\r\nhost: audit\r\nauthorization: Bearer ${token}\r\n${framing}\r\n`, () => pump());
    });
    const size = 200 * 1024 * 1024;
    for (const framing of [`content-type: application/json\r\ncontent-length: ${size}\r\n`, 'content-type: application/json\r\ntransfer-encoding: chunked\r\n']) {
      const result = await send('POST', framing, size);
      expect(result.closed, framing).toBe(true);
      expect(result.sent, framing).toBeLessThan(20 * 1024 * 1024);
      // Đóng khi client còn gửi có thể làm client mất phản hồi (RST); có phản hồi thì phải là 405.
      if (result.response) expect(result.response).toMatch(/^HTTP\/1\.1 405 /);
    }
    for (const [method, status] of [['GET', 200], ['DELETE', 405]] as const) {
      const result = await send(method, '', 0);
      expect(result.response).toMatch(new RegExp(`^HTTP/1\\.1 ${status} `));
      expect(result.response.toLowerCase()).not.toContain('connection: close');
      expect(result.closed).toBe(false);
    }
  });

  it('sự kiện 2 năm vẫn còn (CTX-AUDIT-001-AC05, EC21)', async () => {
    const old = new Date();
    old.setFullYear(old.getFullYear() - 2);
    const [oldest] = await seed([{ projectId: PROJECT, at: old.toISOString() }, { projectId: PROJECT }, { projectId: PROJECT }]);
    const first = await list(ofProject(PROJECT), { limit: '2' });
    const last = await list(ofProject(PROJECT), { limit: '2', cursor: first.nextCursor as string });
    expect(last.items.map((item) => item.id)).toEqual([oldest]);
    expect(last.nextCursor).toBeNull();
  });

  it('project khác tài khoản trả rỗng (EC13)', async () => {
    await seed([{ projectId: PROJECT, accountId: ACCOUNT_B }]);
    for (const projectId of [PROJECT, uuidv7()]) expect(await list(ofProject(projectId))).toEqual({ items: [], nextCursor: null });
  });

  it('/me chỉ cấp tài khoản (EC14)', async () => {
    const [account, project] = await seed([{}, { projectId: PROJECT }]);
    expect((await list(ME, { objectType: 'reference', objectId: RUN })).items.map((item) => item.id)).toEqual([account]);
    expect((await list(ofProject(PROJECT))).items.map((item) => item.id)).toEqual([project]);
  });

  it('cách ly tài khoản (EC15)', async () => {
    await seed([{}, { projectId: PROJECT }]);
    for (const url of [ME, ofProject(PROJECT)]) {
      expect((await list(url)).items).toHaveLength(1);
      expect((await list(url, {}, ACCOUNT_B)).items).toEqual([]);
    }
  });

  // Hai lớp cách ly che cho nhau ở ca EC15: tắt từng lớp để lớp kia phải tự giữ.
  it('đọc bằng _app, không bằng _system (EC15, QC Lần 1 G3)', async () => {
    const [id] = await seed([{}]);
    await pg.query(DATABASE, 'REVOKE SELECT ON app.audit_event FROM sires_audit_system');
    try {
      expect((await list(ME)).items.map((item) => item.id)).toEqual([id]);
    } finally {
      await pg.query(DATABASE, 'GRANT SELECT ON app.audit_event TO sires_audit_system');
    }
  });

  it('truy vấn tự lọc theo tài khoản khi không có RLS (EC15, QC Lần 1 G3)', async () => {
    const [own, ownProject] = await seed([{}, { projectId: PROJECT }, { accountId: ACCOUNT_B }, { accountId: ACCOUNT_B, projectId: PROJECT }]);
    await pg.query(DATABASE, 'ALTER TABLE app.audit_event DISABLE ROW LEVEL SECURITY');
    try {
      expect((await list(ME)).items.map((item) => item.id)).toEqual([own]);
      expect((await list(ofProject(PROJECT))).items.map((item) => item.id)).toEqual([ownProject]);
    } finally {
      await pg.query(DATABASE, 'ALTER TABLE app.audit_event ENABLE ROW LEVEL SECURITY');
    }
  });

  it('lọc theo loại actor', async () => {
    const actors = [{ type: 'researcher', accountId: ACCOUNT_A }, { type: 'agent', agent: 'writing', agentRunId: RUN }, { type: 'system', component: 'indexer' }] as const;
    const ids = await seed(actors.map((actor) => ({ actor })));
    for (const [index, actor] of actors.entries()) {
      expect((await list(ME, { actorType: actor.type })).items.map((item) => item.id)).toEqual([ids[index]]);
    }
  });

  const cursorOf = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  it('tham số sai trả 400 (EC16)', async () => {
    const cases: Array<[string, Record<string, string>, string]> = [
      [ofProject('khong-phai-uuid'), {}, 'projectId'],
      ...([
        ['limit', '0'], ['limit', '201'], ['limit', '-1'], ['limit', '1.5'], ['limit', 'abc'], ['limit', ''],
        ['objectId', 'x'], ['objectType', 'a\0b'], ['actorType', 'robot'],
        ['from', 'hôm qua'], ['from', '2026-12-01'], ['from', '0000-01-01T00:00:00Z'], ['to', '2026-02-30T00:00:00Z'],
        ['cursor', ''], ['cursor', '%%%'], ['cursor', cursorOf({})], ['cursor', cursorOf(['2026-12-01T00:00:00Z'])],
        ['cursor', cursorOf(['2026-99-01T00:00:00.000000Z', RUN])], ['cursor', cursorOf(['2026-12-01T00:00:00.000000Z', 'x'])],
      ] as const).map(([field, value]): [string, Record<string, string>, string] => [ME, { [field]: value }, field]),
    ];
    for (const [url, query, field] of cases) {
      const response = await request(url, { query });
      expect(response.statusCode, JSON.stringify([url, query])).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(response.json()).toMatchObject({ code: 'validation_failed', errors: [{ field }] });
    }
    expect((await request(`${ME}?limit=1&limit=2`)).statusCode).toBe(400);
    for (const category of ['', 'khac', 'approval,', 'approval,khac']) {
      const response = await request(ME, { query: { category } });
      expect(response.statusCode, category).toBe(400);
      expect(response.json()).toMatchObject({ code: 'validation_failed', errors: [{ field: expect.stringMatching(/^category/) }] });
    }
    expect((await request(ME, { query: { category: 'approval,change' } })).statusCode).toBe(200);
  });

  it('phân trang ổn định (EC03, EC17)', async () => {
    const same = '2026-12-01T00:00:00.000Z';
    const ids = await seed([
      ...Array.from({ length: 55 }, () => ({ at: same })),
      // Khác nhau dưới mili giây: cursor phải giữ micro giây.
      { at: '2026-12-01T00:00:00.000001Z' }, { at: '2026-12-01T00:00:00.000002Z' },
      { at: '2026-12-02T00:00:00.000Z' }, { at: '2026-11-30T00:00:00.000Z' },
    ]);
    const expected = [ids[57], ids[56], ids[55], ...ids.slice(0, 55).sort().reverse(), ids[58]];
    const first = await list(ME);
    expect(first.items.map((item) => item.id)).toEqual(expected.slice(0, 50));
    for (const limit of [1, 2, 7, 59, 200]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: Page = await list(ME, { limit: String(limit), ...(cursor ? { cursor } : {}) });
        expect(page.items.length).toBeGreaterThan(0);
        seen.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toEqual(expected);
    }
  });

  it('lọc thời gian (EC18)', async () => {
    const times = ['2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z', '2026-12-03T00:00:00.000Z'];
    const ids = await seed(times.map((at) => ({ at })));
    const found = async (query: Record<string, string>) => (await list(ME, query)).items.map((item) => ids.indexOf(item.id));
    expect(await found({ from: times[1] })).toEqual([2, 1]);
    expect(await found({ to: times[1] })).toEqual([0]);
    expect(await found({ from: times[0], to: times[2] })).toEqual([1, 0]);
    // Cùng mốc ở múi giờ khác, kể cả độ lệch PostgreSQL không nhận (trên 15:59).
    expect(await found({ from: '2026-12-02T07:00:00+07:00' })).toEqual([2, 1]);
    expect(await found({ from: '2026-12-02T20:00:00+20:00' })).toEqual([2, 1]);
    expect(await found({ from: '2026-12-02T00:00:00.000001Z', to: '2026-12-02T00:00:00.000002Z' })).toEqual([]);
    for (const query of [{ from: times[1], to: times[1] }, { from: times[2], to: times[1] }, { from: times[1], to: '2026-12-02T07:00:00+07:00' }]) {
      const response = await request(ME, { query });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'validation_failed' });
    }
  });

  it('token không phải gateway bị từ chối (EC19)', async () => {
    const agentRun = await issueAgentRunToken(keys.signer('orchestration'), {
      audience: ['audit'], agentRunId: RUN, agentScope: {}, agent: 'synthesis', accountId: ACCOUNT_A, projectId: PROJECT,
    });
    const noAccount = await issueServiceToken(keys.signer('gateway'), { audience: 'audit', actor: { type: 'system', component: 'gateway' } });
    const cases: Array<[string | null, number, string]> = [
      [null, 401, 'invalid_service_token'],
      ['khong.phai.jwt', 401, 'invalid_service_token'],
      [await gatewayToken(ACCOUNT_A, 'gateway', 'library'), 401, 'invalid_service_token'],
      [noAccount, 401, 'invalid_service_token'],
      [await gatewayToken(ACCOUNT_A, 'library'), 403, 'caller_not_allowed'],
      [agentRun, 403, 'caller_not_allowed'],
    ];
    for (const url of [ME, ofProject(PROJECT)]) {
      for (const [token, status, code] of cases) {
        const response = await request(url, { token });
        expect(response.statusCode).toBe(status);
        expect(response.json()).toMatchObject({ code, status });
      }
    }
    expect((await request('/health', { token: null })).statusCode).toBe(200);
  });
});

describe('category', () => {
  const EMPTY: AuditCategoryTable = { apr: {}, actions: [] };
  const TRIAL: AuditCategoryTable = {
    apr: { 'APR-04': 'approval' },
    actions: [
      { action: 'prompt.answered', category: 'decision' },
      { action: 'reference.updated', category: 'change' },
      { action: 'workflow.status_changed', actorType: 'system', category: 'agent_event' },
    ],
  };
  const SYSTEM = { type: 'system', component: 'recovery' } as const;

  /** Service thật với bảng bơm qua provider của Nest. */
  async function withTable<T>(table: AuditCategoryTable, work: (list: (query?: Record<string, string>) => Promise<Page>) => Promise<T>): Promise<T> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AUDIT_DATABASE_CONFIG).useValue(readDatabaseConfig({
        DATABASE_APP_URL: pg.url(DATABASE, 'app'), DATABASE_SYSTEM_URL: pg.url(DATABASE, 'system'),
      }))
      .overrideProvider(AUDIT_MESSAGING_CONFIG).useValue(readMessagingConfig({ RABBITMQ_URL: 'amqp://127.0.0.1:1' }))
      .overrideProvider(AUDIT_CATEGORY_TABLE).useValue(table).compile();
    try {
      const service = moduleRef.get(AuditEventsService);
      return await work((query = {}) => service.list(ACCOUNT_A, null, auditEventQuerySchema.parse(query)));
    } finally { await moduleRef.close(); }
  }
  const groups = (page: Page) => Object.fromEntries(page.items.map((item) => [item.id, item.category]));

  it('sự kiện chưa có nhóm (EC23)', async () => {
    const [unknown, byResearcher, approved] = await seed([{ action: 'session.created' }, { action: 'workflow.status_changed' }, { apr: 'APR-04' }]);
    await withTable(TRIAL, async (list) => {
      const page = await list();
      expect(groups(page)).toEqual({ [unknown]: undefined, [byResearcher]: undefined, [approved]: 'approval' });
      expect(page.items.filter((item) => 'category' in item).map((item) => item.id)).toEqual([approved]);
      expect(Object.keys(groups(await list({ category: 'approval,change,decision,agent_event' })))).toEqual([approved]);
      expect(await list({ category: 'change' })).toEqual({ items: [], nextCursor: null });
    });
    await withTable(EMPTY, async (list) => {
      const page = await list();
      expect(page.items).toHaveLength(3);
      expect(page.items.some((item) => 'category' in item)).toBe(false);
      for (const category of ['approval', 'change', 'decision', 'agent_event']) expect((await list({ category })).items).toEqual([]);
    });
  });

  it('lọc nhiều nhóm (EC24)', async () => {
    const at = (minute: number) => `2026-12-01T00:0${minute}:00.000Z`;
    const ids = await seed([
      { apr: 'APR-04', at: at(0) }, { action: 'session.created', at: at(1) }, { action: 'reference.updated', at: at(2) },
      { action: 'prompt.answered', at: at(3) }, { action: 'session.created', at: at(4) }, { action: 'reference.updated', at: at(5) },
      { action: 'reference.updated', at: at(6), objectType: 'project' }, { action: 'workflow.status_changed', actor: SYSTEM, at: at(7) },
    ]);
    await withTable(TRIAL, async (list) => {
      const query = { category: 'approval,change', objectType: 'reference', limit: '2' };
      const first = await list(query);
      expect(first.items.map((item) => item.id)).toEqual([ids[5], ids[2]]);
      const second = await list({ ...query, cursor: first.nextCursor as string });
      expect(second.items.map((item) => item.id)).toEqual([ids[0]]);
      expect(second.nextCursor).toBeNull();
      expect((await list({ category: 'agent_event' })).items.map((item) => item.id)).toEqual([ids[7]]);
      expect((await list({ category: 'decision', actorType: 'system' })).items).toEqual([]);
    });
  });

  it('đổi bảng áp cho sự kiện cũ (EC25)', async () => {
    const [id] = await seed([{ action: 'reference.updated', at: '2024-12-01T00:00:00.000Z' }]);
    await withTable(TRIAL, async (list) => expect(groups(await list({ category: 'change' }))).toEqual({ [id]: 'change' }));
    const changed: AuditCategoryTable = { apr: {}, actions: [{ action: 'reference.updated', category: 'decision' }] };
    await withTable(changed, async (list) => {
      expect(groups(await list({ category: 'decision' }))).toEqual({ [id]: 'decision' });
      expect((await list({ category: 'change' })).items).toEqual([]);
    });
  });

  it('apr xét trước action (EC26)', async () => {
    const action = 'prompt.answered';
    const [withApr, withoutApr, apr10] = await seed([{ action, apr: 'APR-04' }, { action }, { action, apr: 'APR-10' }]);
    await withTable(TRIAL, async (list) => {
      expect(groups(await list())).toEqual({ [withApr]: 'approval', [withoutApr]: 'decision', [apr10]: 'decision' });
      expect(Object.keys(groups(await list({ category: 'approval' })))).toEqual([withApr]);
      expect(Object.keys(groups(await list({ category: 'decision' }))).sort()).toEqual([withoutApr, apr10].sort());
    });
    // Mục có loại actor xét trước mục chung của cùng action.
    const both: AuditCategoryTable = { apr: {}, actions: [{ action, category: 'change' }, { action, actorType: 'researcher', category: 'decision' }] };
    const [bySystem] = await seed([{ action, actor: SYSTEM }]);
    await withTable(both, async (list) => expect(groups(await list())).toEqual({
      [withApr]: 'decision', [withoutApr]: 'decision', [apr10]: 'decision', [bySystem]: 'change',
    }));
  });

  it('bảng thật khớp OQ-124 (EC23, EC25, EC26)', async () => {
    const tableKeys = auditCategoryTable.actions.map(({ action, actorType }) => `${action}|${actorType ?? '*'}`);
    expect(new Set(tableKeys).size).toBe(tableKeys.length);
    const agent = { type: 'agent', agent: 'evidence_retrieval', agentRunId: RUN } as const;
    const approvals = ['APR-01', 'APR-02', 'APR-03', 'APR-04', 'APR-05', 'APR-06', 'APR-07', 'APR-08', 'APR-09'] as const;
    const cases: Array<[Partial<AuditEvent>, AuditEvent['category']]> = [
      ...approvals.map((apr): [Partial<AuditEvent>, 'approval'] => [{ action: 'chua.xep', apr }, 'approval']),
      // "Hành động agent bị từ chối": chỉ khi actor là agent.
      [{ action: 'evidence.cross_account_denied', actor: agent }, 'agent_event'],
      [{ action: 'evidence.cross_account_denied' }, undefined],
      [{ action: 'chua.xep', apr: 'APR-10' }, undefined],
      [{ action: 'evidence.excluded' }, undefined],
      [{ action: 'evidence.restored' }, undefined],
      [{ action: 'chua.xep' }, undefined],
    ];
    const ids = await seed(cases.map(([event]) => event));
    await withTable(auditCategoryTable, async (list) => {
      expect(groups(await list())).toEqual(Object.fromEntries(ids.map((id, index) => [id, cases[index][1]])));
      for (const category of ['approval', 'change', 'decision', 'agent_event'] as const) {
        expect(Object.keys(groups(await list({ category }))).sort()).toEqual(ids.filter((_id, index) => cases[index][1] === category).sort());
      }
    });
  });
});
