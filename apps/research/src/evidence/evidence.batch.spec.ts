// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { knowledgeStub } from '../clients/knowledge.testkit';
import { AGENT_ACTOR } from '../db/database.testkit';
import { EvidenceService } from './evidence.service';
import { EvidenceBatch, type EvidenceBatchInput } from './evidence.batch';
import { evidenceTestDatabase } from './evidence.testkit';

describe('evidence agent batch', () => {
  const db = evidenceTestDatabase();
  async function setup() {
    const tenant = await db.tenant();
    const chunkId = randomUUID();
    const knowledge = knowledgeStub();
    knowledge.getChunks.mockResolvedValue({ items: [{
      chunkId, referenceId: tenant.referenceId, page: 2, charStart: 20, charEnd: 27, text: '😀A A ok',
    }] });
    knowledge.verifyQuotes.mockResolvedValue({ items: [{
      chunkId, similarity: 1, found: true, location: { page: 2, paragraph: 1, charStart: 23, charEnd: 24 },
    }] });
    const input: EvidenceBatchInput = {
      meta: {
        agentRunId: AGENT_ACTOR.agentRunId, outputIndex: 0,
        provenance: { createdBy: { ...AGENT_ACTOR, type: 'agent', agent: 'analysis', instance: 'A' }, provider: 'openai', model: 'test-model', inputs: [{ type: 'reference', id: tenant.referenceId }] },
      },
      items: [{ referenceId: tenant.referenceId, chunkId, quote: 'a' }],
    };
    return { ...tenant, input, chunkId, knowledge, batch: new EvidenceBatch(db.app(), db.system(), knowledge) };
  }

  it('fuzzy quote stores verbatim chunk text and provenance is stored', async () => {
    const { accountId, projectId, input, batch, knowledge } = await setup();
    const ack = await batch.create(accountId, projectId, 'evidence-batch-1', input);
    const scope = { accountId, projectId };
    expect(knowledge.getChunks).toHaveBeenCalledWith({ chunkIds: [input.items[0].chunkId] }, scope);
    expect(knowledge.verifyQuotes).toHaveBeenCalledWith({
      items: [{ chunkId: input.items[0].chunkId, quote: 'a' }],
    }, scope);
    expect(ack.refs).toHaveLength(1);
    expect(ack.rejected).toEqual([]);
    const [row] = await db.rows('SELECT quote, location, provenance FROM app.evidence WHERE id = $1', [ack.refs[0].id]);
    expect(row).toEqual({ quote: 'A', location: { page: 2, paragraph: 1, charStart: 23, charEnd: 24 }, provenance: {
      ...input.meta.provenance, inputs: [{ ...input.meta.provenance.inputs[0], version: null }],
    } });
    const page = await new EvidenceService(db.app(), knowledgeStub()).list(accountId, projectId, { limit: 50 });
    expect(page.items[0].provenance).toEqual(input.meta.provenance);
    expect(await db.rows('SELECT input_id FROM app.provenance_input WHERE dependent_id = $1', [ack.refs[0].id]))
      .toEqual([{ input_id: input.items[0].referenceId }]);
  });

  it('invalid verification offset rolls back the batch and keeps key free', async () => {
    const { accountId, projectId, chunkId, input, knowledge, batch } = await setup();
    const [candidate] = input.items;
    input.items.push(candidate);
    const match = { chunkId, found: true, similarity: 1, location: { page: 2, charStart: 23, charEnd: 24 } };
    knowledge.verifyQuotes.mockResolvedValueOnce({ items: [match, { ...match, location: { page: 2, charStart: 23, charEnd: 999 } }] });
    await expect(batch.create(accountId, projectId, 'evidence-retry-1', input)).rejects.toMatchObject({ code: 'internal_error' });
    expect(await db.rows('SELECT id FROM app.evidence WHERE account_id = $1', [accountId])).toEqual([]);
    expect(await db.rows('SELECT key FROM app.idempotency_key WHERE account_id = $1', [accountId])).toEqual([]);
    knowledge.verifyQuotes.mockResolvedValueOnce({ items: [match, { chunkId, found: false, similarity: 0 }] });
    const ack = await batch.create(accountId, projectId, 'evidence-retry-1', input);
    expect(ack.refs).toHaveLength(1);
    expect(ack.rejected).toEqual([{ index: 1, code: 'validation_failed', message: expect.any(String) }]);
    expect(await batch.create(accountId, projectId, 'evidence-retry-1', input)).toEqual(ack);
    await expect(batch.create(accountId, projectId, 'evidence-retry-1', { ...input, items: [] }))
      .rejects.toMatchObject({ code: 'idempotency_key_reused' });
    expect(knowledge.verifyQuotes).toHaveBeenCalledTimes(2);
  });

  it('untrusted reference is rejected item alongside valid evidence', async () => {
    const { accountId, projectId, input, batch } = await setup();
    const [pending] = await db.rows<{ reference_id: string }>(
      "INSERT INTO replica.reference_state (reference_id, account_id, approval_status, source_version) VALUES ($1, $2, 'Pending Approval', 1) RETURNING reference_id",
      [randomUUID(), accountId],
    );
    await db.rows("INSERT INTO replica.project_reference_scope VALUES ($1, $2, $3, 'Active', 1, now())",
      [projectId, pending.reference_id, accountId]);
    input.items.push({ ...input.items[0], chunkId: randomUUID(), referenceId: pending.reference_id });
    const ack = await batch.create(accountId, projectId, 'evidence-mixed-1', input);
    expect(ack.refs).toHaveLength(1);
    expect(ack.rejected).toEqual([{ index: 1, code: 'reference_not_trusted', message: expect.any(String) }]);
  });

  it('writes duplicate evidence items and rejects untrusted or archived references by item', async () => {
    const { accountId, projectId, input, referenceId, chunkId, knowledge, batch } = await setup();
    input.items.push(input.items[0]);
    const match = { chunkId, found: true, similarity: 1, location: { page: 2, charStart: 23, charEnd: 24 } };
    knowledge.verifyQuotes.mockResolvedValueOnce({ items: [match, match] });
    const duplicates = await batch.create(accountId, projectId, 'evidence-duplicate-1', input);
    expect(new Set(duplicates.refs.map(({ id }) => id)).size).toBe(2);
    await db.rows("UPDATE replica.reference_state SET approval_status = 'Revoked' WHERE reference_id = $1", [referenceId]);
    const untrusted = await batch.create(accountId, projectId, 'evidence-untrusted-1', input);
    expect(untrusted.rejected?.map(({ code }) => code)).toEqual(['reference_not_trusted', 'reference_not_trusted']);
    await db.rows("UPDATE replica.project_state SET status = 'Archived' WHERE project_id = $1", [projectId]);
    const archived = await batch.create(accountId, projectId, 'evidence-archived-1', input);
    expect(archived.rejected?.map(({ code }) => code)).toEqual(['project_archived', 'project_archived']);
    expect(await batch.create(accountId, projectId, 'evidence-empty-1', { ...input, items: [] })).toEqual({ refs: [], rejected: [] });
  });

  it('cross account item is rejected and audited', async () => {
    const { accountId, projectId, input, knowledge, batch } = await setup();
    input.items[0].referenceId = (await db.tenant()).referenceId;
    await expect(batch.create(accountId, projectId, 'evidence-batch-2', input)).resolves
      .toEqual({ refs: [], rejected: [{ index: 0, code: 'not_found' }] });
    expect(knowledge.getChunks).not.toHaveBeenCalled();
    expect(await db.rows("SELECT routing_key FROM app.outbox WHERE account_id = $1 AND kind = 'audit'", [accountId]))
      .toEqual([{ routing_key: 'audit.recorded' }]);
  });
});
