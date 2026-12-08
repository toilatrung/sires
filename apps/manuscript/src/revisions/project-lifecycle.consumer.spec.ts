// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import {
  buildEnvelope,
  EventConsumer,
  OutboxRelay,
  writeEvent,
  type EventEnvelope,
  type TenantDatabase,
} from '@sires/platform';
import { FakeBroker, startRabbitMq, type StartedRabbitMq } from '@sires/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  insertRevision,
  seedManuscript,
  startManuscriptPostgres,
  type ManuscriptPostgres,
} from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { projectLifecycleHandler } from './project-lifecycle.consumer';

describe('Replica vòng đời project và outbox', () => {
  const database = 'manuscript_lifecycle_test';
  let pg: ManuscriptPostgres;
  let pool: Pool;
  let system: TenantDatabase;
  let rabbit: StartedRabbitMq;
  beforeAll(async () => {
    pg = await startManuscriptPostgres();
    await pg.createDatabase(database);
    await runMigrations(pg.url(database, 'migrator'));
    pool = new Pool({ connectionString: pg.url(database, 'system') });
    system = drizzle(pool);
  }, 120_000);
  afterAll(async () => {
    await pool?.end();
    await Promise.all([pg?.stop(), rabbit?.stop()]);
  }, 60_000);

  it('Active, Archived, deleted, restored và version cũ (EC03, EC24)', async () => {
    const seed = await seedManuscript(pg, database);
    const make = (version: number, change: string, status: string) =>
      buildEnvelope({
        producer: 'workspace',
        type: 'project.lifecycle_changed',
        accountId: seed.accountId,
        projectId: seed.projectId,
        aggregate: { type: 'project', id: seed.projectId, version },
        data: { change, status },
      });
    const deliver = async (envelope: EventEnvelope) => {
      const broker = new FakeBroker<EventEnvelope>({ duplicateRate: 1 });
      broker.subscribe('manuscript', 'project.lifecycle_changed', async (item, meta) =>
        system.transaction((tx) => projectLifecycleHandler.handle(item, tx, meta)),
      );
      broker.publish(envelope);
      await broker.flush();
    };
    const replica = () =>
      pg.admin(
        database,
        'SELECT status, deleted_at, source_version::int AS version FROM replica.project_state WHERE project_id = $1',
        [seed.projectId],
      );
    await deliver(make(2, 'created', 'Active'));
    expect(await replica()).toEqual([{ status: 'Active', deleted_at: null, version: 2 }]);
    await deliver(make(3, 'archived', 'Archived'));
    const write = () =>
      pg.asRole(database, 'app', seed.accountId, (client) =>
        insertRevision(client, seed, { number: 2, parentId: seed.revisionId }),
      );
    await expect(write()).rejects.toMatchObject({ code: '23514' });
    await deliver(make(4, 'unarchived', 'Active'));
    await deliver(make(3, 'archived', 'Archived'));
    expect(await replica()).toEqual([{ status: 'Active', deleted_at: null, version: 4 }]);
    await deliver(make(5, 'deleted', 'Active'));
    expect(await replica()).toEqual([{ status: 'Active', deleted_at: expect.any(Date), version: 5 }]);
    await deliver(make(6, 'restored', 'Active'));
    expect(await replica()).toEqual([{ status: 'Active', deleted_at: null, version: 6 }]);
    await expect(write()).resolves.toEqual(expect.any(String));

    await deliver(make(7, 'deleted', 'Active'));
    await deliver(make(9, 'archived', 'Archived'));
    await deliver(make(8, 'restored', 'Active'));
    expect(await replica()).toEqual([{ status: 'Archived', deleted_at: null, version: 9 }]);

    await deliver(make(10, 'unarchived', 'Active'));
    await deliver(make(7, 'deleted', 'Active'));
    expect(await replica()).toEqual([{ status: 'Active', deleted_at: null, version: 10 }]);
  });

  it('relay publish và consumer ghi inbox rồi cập nhật replica', async () => {
    rabbit = await startRabbitMq();
    const options = { db: system, amqpUrl: rabbit.amqpUrl, service: 'manuscript' };
    const consumer = new EventConsumer({ ...options, handlers: [projectLifecycleHandler] });
    const relay = new OutboxRelay(options);
    try {
      await consumer.start();
      const accountId = randomUUID();
      const projectId = randomUUID();
      const event = await writeEvent(system, {
        producer: 'workspace',
        type: 'project.lifecycle_changed',
        accountId,
        projectId,
        aggregate: { type: 'project', id: projectId, version: 1 },
        data: { change: 'created', status: 'Active' },
      });
      expect(await relay.runOnce()).toMatchObject({ leader: true, published: 1, failed: 0 });
      await expect
        .poll(
          async () => pg.admin(database, 'SELECT status FROM replica.project_state WHERE project_id = $1', [projectId]),
          { timeout: 10_000 },
        )
        .toEqual([{ status: 'Active' }]);
      expect(await pg.admin(database, 'SELECT event_id FROM app.inbox WHERE event_id = $1', [event.id])).toEqual([
        { event_id: event.id },
      ]);
    } finally {
      await Promise.all([consumer.stop(), relay.stop()]);
    }
  }, 120_000);
});
