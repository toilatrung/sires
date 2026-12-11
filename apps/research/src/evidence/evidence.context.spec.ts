// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { knowledgeStub } from '../clients/knowledge.testkit';
import { libraryStub } from '../clients/library.testkit';
import { insertArtifact, insertClaim, insertVersion, SYSTEM_ACTOR } from '../db/database.testkit';
import { evidence } from '../db/schema';
import { EvidenceContext } from './evidence.context';
import { quoteContext, type KnowledgeChunk } from './evidence.offsets';
import { evidenceTestDatabase } from './evidence.testkit';

describe('quote context offsets', () => {
  const chunk: KnowledgeChunk = { chunkId: randomUUID(), referenceId: randomUUID(), page: 2, charStart: 20, charEnd: 27, text: '😀A A ok' };
  it('context cut by code point at the second matching quote', () => {
    expect(quoteContext(chunk, { page: 2, charStart: 23, charEnd: 24 }, 'A')).toEqual({ before: '😀A ', after: ' ok' });
  });
  it('uses only a unique exact match for legacy evidence', () => {
    expect(quoteContext(chunk, { page: 2 }, 'A')).toBeUndefined();
    expect(quoteContext(chunk, { page: 2 }, 'ok')).toEqual({ before: '😀A A ', after: '' });
  });
  it('degrades on invalid offsets, mismatched quote and wrong page', () => {
    expect(quoteContext(chunk, { page: 2, charStart: 23, charEnd: 999 }, 'A')).toBeUndefined();
    expect(quoteContext(chunk, { page: 2, charStart: 23 }, 'A')).toBeUndefined();
    expect(quoteContext(chunk, { page: 2, charStart: 23, charEnd: 24 }, 'Z')).toBeUndefined();
    expect(quoteContext(chunk, { page: 1, charStart: 23, charEnd: 24 }, 'A')).toBeUndefined();
  });
});

describe('evidence in context', () => {
  const db = evidenceTestDatabase();
  it('returns merged artifact links and claims under project scope', async () => {
    const tenant = await db.tenant();
    const { accountId, projectId, referenceId } = tenant;
    const chunkId = randomUUID();
    const [row] = await db.system().insert(evidence).values({
      ...tenant, chunkId, quote: 'A', location: { page: 1 }, createdBy: SYSTEM_ACTOR,
    }).returning({ id: evidence.id });
    const { artifactId, versionId, claimId } = await db.asSystem(async (client) => {
      const artifactId = await insertArtifact(client, accountId, projectId);
      const versionId = await insertVersion(client, accountId, projectId, artifactId);
      const claimId = await insertClaim(client, accountId, projectId);
      await client.query('UPDATE app.claim SET artifact_version_id = $1 WHERE id = $2', [versionId, claimId]);
      await client.query("INSERT INTO app.claim_evidence_link VALUES ($1, $2, $3, $4, 'supports', now(), $5)",
        [accountId, projectId, claimId, row.id, SYSTEM_ACTOR]);
      await client.query("INSERT INTO app.provenance_input VALUES ($1, 'artifact_version', $2, 'evidence', $3, 1)",
        [accountId, versionId, row.id]);
      return { artifactId, versionId, claimId };
    });
    const knowledge = knowledgeStub();
    knowledge.getChunks.mockResolvedValue({ items: [{
      chunkId, referenceId, page: 1, text: 'before A after',
    }] });
    const library = libraryStub();
    const now = new Date().toISOString();
    library.lookupReferences.mockResolvedValue({ items: [{
      id: referenceId, accountId, createdAt: now, createdBy: { type: 'system', component: 'test' }, rowVersion: 1,
      metadata: { title: 'Source', authors: [], identifiers: {}, source: 'bibtex', retrievedAt: now },
      metadataVersion: 1, bibtexKey: 'source', origin: 'manual', approvalStatus: 'Trusted', indexingStatus: 'Indexed',
    }] });
    const context = new EvidenceContext(db.app(), knowledge, library);
    expect(await context.get(accountId, projectId, row.id)).toMatchObject({
      referenceId, reference: { id: referenceId }, quote: 'A', before: 'before ', after: ' after',
      linkedClaimIds: [claimId],
      linkedArtifactVersions: [{ type: 'artifact_version', id: versionId, artifactId }],
      manuscriptUsages: [],
    });
    expect(library.lookupReferences).toHaveBeenCalledWith({ referenceIds: [referenceId] }, { accountId, projectId });
  });

  it('returns the evidence when context dependencies fail', async () => {
    const tenant = await db.tenant();
    const chunkId = randomUUID();
    const [row] = await db.system().insert(evidence).values({
      ...tenant, chunkId, quote: 'A', location: { page: 2, charStart: 23, charEnd: 24 }, createdBy: SYSTEM_ACTOR,
      status: 'Stale', statusReason: 'reference_revoked',
    }).returning({ id: evidence.id });
    const knowledge = knowledgeStub();
    const context = new EvidenceContext(db.app(), knowledge, libraryStub());
    const degraded = await context.get(tenant.accountId, tenant.projectId, row.id);
    expect(degraded).toMatchObject({ id: row.id, status: 'Stale', statusReason: 'reference_revoked', manuscriptUsages: [] });
    expect(degraded).not.toHaveProperty('before');
    expect(degraded).not.toHaveProperty('reference');

    knowledge.getChunks.mockResolvedValue({ items: [{
      chunkId, referenceId: tenant.referenceId, page: 2, charStart: 20, charEnd: 27, text: '😀A A ok',
    }] });
    expect(await context.get(tenant.accountId, tenant.projectId, row.id)).toMatchObject({ before: '😀A ', after: ' ok' });
    knowledge.getChunks.mockResolvedValueOnce({ items: [], notFound: [chunkId] });
    expect(await context.get(tenant.accountId, tenant.projectId, row.id)).not.toHaveProperty('before');
    const other = await db.tenant();
    await expect(context.get(other.accountId, other.projectId, row.id)).rejects.toMatchObject({ code: 'not_found' });
  });
});
