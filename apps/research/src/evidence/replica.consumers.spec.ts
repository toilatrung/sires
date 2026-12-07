// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { EventConsumer, type EventEnvelope } from '@sires/platform';
import { describe, expect, it } from 'vitest';
import { insertClaim, seedProject, SYSTEM_ACTOR } from '../db/database.testkit';
import { evidence } from '../db/schema';
import { evidenceTestDatabase } from './evidence.testkit';
import { researchReplicaHandler } from './replica.consumers';

describe('research replicas', () => {
  const db = evidenceTestDatabase();

  it('revoked makes active evidence stale, duplicate delivery is ignored and older version is dropped', async () => {
    const tenant = await db.tenant();
    const otherProject = await db.asSystem((client) => seedProject(client, tenant.accountId));
    await db.rows("INSERT INTO replica.project_reference_scope VALUES ($1, $2, $3, 'Active', 1, now())",
      [otherProject, tenant.referenceId, tenant.accountId]);
    const seed = (projectId: string, status: 'Active' | 'Excluded') => ({
      ...tenant, projectId, status, chunkId: randomUUID(), quote: 'Text', location: { page: 1 }, createdBy: SYSTEM_ACTOR,
    });
    const [row, , , , excluded] = await db.system().insert(evidence).values([
      seed(tenant.projectId, 'Active'), seed(tenant.projectId, 'Active'),
      seed(otherProject, 'Active'), seed(otherProject, 'Active'), seed(tenant.projectId, 'Excluded'),
    ]).returning({ id: evidence.id });
    const claimId = await db.asSystem((client) => insertClaim(client, tenant.accountId, tenant.projectId));
    await db.rows("INSERT INTO app.claim_evidence_link VALUES ($1, $2, $3, $4, 'supports', now(), $5)",
      [tenant.accountId, tenant.projectId, claimId, row.id, SYSTEM_ACTOR]);
    const consumer = new EventConsumer({
      service: 'research',
      db: db.system(),
      amqpUrl: 'amqp://127.0.0.1',
      handlers: [researchReplicaHandler],
    });
    const event = (toState: string, version: number): EventEnvelope => ({
      id: randomUUID(), accountId: tenant.accountId, schemaVersion: 1, type: 'reference.status_changed',
      producer: 'library', occurredAt: new Date().toISOString(),
      aggregate: { type: 'reference', id: tenant.referenceId, version },
      data: { objectType: 'reference', objectId: tenant.referenceId, toState, metadataVersion: 1 },
    });
    const deliver = (message: EventEnvelope) => consumer.handle({
      content: Buffer.from(JSON.stringify(message)),
      fields: { consumerTag: '', deliveryTag: 1, redelivered: false, exchange: 'sires.events', routingKey: `${message.type}.${message.data.toState}` },
      properties: { messageId: message.id, headers: {} },
    } as Parameters<EventConsumer['handle']>[0]);

    const revoked = event('Revoked', 3);
    expect(await deliver(revoked)).toBe('applied');
    expect(await deliver(revoked)).toBe('duplicate');
    expect(await deliver(event('Trusted', 2))).toBe('applied');
    expect(await db.rows('SELECT approval_status FROM replica.reference_state WHERE reference_id = $1', [tenant.referenceId]))
      .toEqual([{ approval_status: 'Revoked' }]);
    expect(await db.rows('SELECT status, status_reason FROM app.evidence WHERE id = $1', [row.id]))
      .toEqual([{ status: 'Stale', status_reason: 'reference_revoked' }]);
    expect(await db.rows("SELECT count(*)::int AS count FROM app.evidence WHERE account_id = $1 AND status = 'Stale'", [tenant.accountId]))
      .toEqual([{ count: 4 }]);
    expect(await db.rows('SELECT status FROM app.evidence WHERE id = $1', [excluded.id])).toEqual([{ status: 'Excluded' }]);
    expect(await db.rows('SELECT needs_review, needs_review_reasons FROM app.claim WHERE id = $1', [claimId]))
      .toEqual([{ needs_review: true, needs_review_reasons: [expect.objectContaining({ cause: 'reference_revoked', sourceId: tenant.referenceId })] }]);
    expect(await db.rows("SELECT count(*)::int AS count FROM app.outbox WHERE account_id = $1 AND routing_key = 'research.object_status_changed.stale'", [tenant.accountId]))
      .toEqual([{ count: 4 }]);
    expect(await deliver(event('Trusted', 4))).toBe('applied');
    expect(await db.rows('SELECT status FROM app.evidence WHERE id = $1', [row.id])).toEqual([{ status: 'Stale' }]);
  });
});
