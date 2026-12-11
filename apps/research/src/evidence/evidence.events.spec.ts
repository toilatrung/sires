// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { ResearchObjectStatusChangedMessage } from '@sires/contracts';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { writeEvidenceAudit, writeResearchStatusEvent } from './evidence.events';
import { evidenceTestDatabase } from './evidence.testkit';

describe('evidence events', () => {
  const db = evidenceTestDatabase();
  const row = () => ({ id: randomUUID(), accountId: randomUUID(), projectId: randomUUID(), taskId: randomUUID(), rowVersion: 2 });
  const actor = { type: 'system', component: 'test' } as const;

  it('payloads match asyncapi', async () => {
    const item = row();
    const expected = {
      objectType: 'claim', objectId: item.id, fromState: 'Draft', toState: 'Draft', taskId: item.taskId, needsReview: true,
    } satisfies ResearchObjectStatusChangedMessage['data'];
    await db.system().transaction(async (tx) => {
      const event = await writeResearchStatusEvent(tx, item, { objectType: 'claim', approvalStatus: 'Draft' }, actor);
      expect(event).toMatchObject({ type: 'research.object_status_changed', producer: 'research', data: expected });
      const audit = await writeEvidenceAudit(tx, item, {
        objectType: 'evidence', action: 'evidence.excluded', fromState: 'Active', toState: 'Excluded',
      }, { type: 'researcher', accountId: item.accountId });
      expect(audit).toMatchObject({ action: 'evidence.excluded', fromState: 'Active', toState: 'Excluded' });
      expect(audit).not.toHaveProperty('category');
    });
    expect(await db.rows('SELECT routing_key FROM app.outbox WHERE account_id = $1 ORDER BY routing_key', [item.accountId]))
      .toEqual([{ routing_key: 'audit.recorded' }, { routing_key: 'research.object_status_changed.draft' }]);
  });

  it('no outbox row on rollback', async () => {
    const item = row();
    await expect(db.system().transaction(async (tx) => {
      await writeResearchStatusEvent(tx, item, { objectType: 'evidence', fromState: 'Active', toState: 'Stale' }, actor);
      throw new Error('rollback');
    })).rejects.toThrow('rollback');
    expect(await db.rows('SELECT id FROM app.outbox WHERE account_id = $1', [item.accountId])).toEqual([]);
  });
});
