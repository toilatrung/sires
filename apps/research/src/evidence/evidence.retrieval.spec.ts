// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { knowledgeStub } from '../clients/knowledge.testkit';
import { seedProject, seedReference, SYSTEM_ACTOR } from '../db/database.testkit';
import { evidence } from '../db/schema';
import { EvidenceService } from './evidence.service';
import { evidenceTestDatabase } from './evidence.testkit';

describe('evidence retrieval and list', () => {
  const db = evidenceTestDatabase();

  it('drops candidates outside replica scope, persists accepted candidates, and lists by cursor', async () => {
    const { accountId, projectId, referenceId } = await db.tenant();
    const foreign = await db.tenant();
    const otherScope = await db.asSystem(async (client) => {
      const otherProjectId = await seedProject(client, accountId);
      return { projectId: otherProjectId, referenceId: await seedReference(client, accountId, otherProjectId) };
    });
    await db.system().insert(evidence).values({
      ...otherScope, accountId, chunkId: randomUUID(), quote: 'Other project', location: { page: 1 }, createdBy: SYSTEM_ACTOR,
    });
    const knowledge = knowledgeStub();
    const allowed = { referenceId, chunkId: randomUUID(), quote: 'A', location: { page: 1 }, relevanceScore: 1 };
    knowledge.retrieveEvidence.mockResolvedValue({
      retrievalConfigVersion: 'rc-1', candidates: [allowed, { ...allowed, referenceId: foreign.referenceId }, { ...allowed, referenceId: otherScope.referenceId }, { ...allowed, chunkId: randomUUID() }],
    });
    const service = new EvidenceService(db.app(), knowledge);
    const actor = { type: 'researcher', accountId } as const;
    const result = await service.retrieve(accountId, projectId, actor, { query: 'A', persist: true, referenceIds: [referenceId, otherScope.referenceId] });
    expect(knowledge.retrieveEvidence).toHaveBeenCalledWith({ query: 'A', topK: 8, referenceIds: [referenceId, otherScope.referenceId] }, { accountId, projectId });
    expect(result.candidates?.map(({ referenceId: id }) => id)).toEqual([referenceId, referenceId]);
    expect(result.candidates?.every(({ evidenceId }) => evidenceId)).toBe(true);
    const first = await service.list(accountId, projectId, { limit: 1, status: 'Active', referenceId });
    const next = await service.list(accountId, projectId, { limit: 1, cursor: first.nextCursor!, referenceId });
    expect(first.items).toHaveLength(1);
    expect(next.items).toHaveLength(1);
    expect(next.items[0].id).not.toBe(first.items[0].id);
    expect(next.nextCursor).toBeNull();
    await expect(service.list(foreign.accountId, projectId, { limit: 1 })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('revoked reference never returned and no candidates creates nothing', async () => {
    const { accountId, projectId, referenceId } = await db.tenant();
    await db.rows("UPDATE replica.reference_state SET approval_status = 'Revoked' WHERE reference_id = $1", [referenceId]);
    const knowledge = knowledgeStub();
    const config = { retrievalConfigVersion: 'rc-1' };
    knowledge.retrieveEvidence
      .mockResolvedValueOnce({ ...config, candidates: [{ referenceId, chunkId: randomUUID(), quote: 'A', location: { page: 1 } }] })
      .mockResolvedValueOnce({ ...config, candidates: [] });
    const service = new EvidenceService(db.app(), knowledge);
    const actor = { type: 'researcher', accountId } as const;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(service.retrieve(accountId, projectId, actor, { query: 'A', persist: true })).resolves.toMatchObject({ candidates: [] });
    }
    expect(await db.rows('SELECT id FROM app.evidence WHERE account_id = $1', [accountId])).toEqual([]);
  });

  it('knowledge failure is 500, and persist on archived project is refused', async () => {
    const { accountId, projectId } = await db.tenant();
    const service = new EvidenceService(db.app(), knowledgeStub());
    const actor = { type: 'researcher', accountId } as const;
    await expect(service.retrieve(accountId, projectId, actor, { query: 'A', persist: true })).rejects.toMatchObject({ code: 'internal_error' });
    expect(await db.rows('SELECT id FROM app.evidence WHERE account_id = $1', [accountId])).toEqual([]);
    await db.rows("UPDATE replica.project_state SET status = 'Archived' WHERE project_id = $1", [projectId]);
    await expect(service.retrieve(accountId, projectId, actor, { query: 'A', persist: true })).rejects.toMatchObject({ code: 'project_archived' });
  });
});
