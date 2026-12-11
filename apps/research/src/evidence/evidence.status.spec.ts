// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { knowledgeStub } from '../clients/knowledge.testkit';
import { SYSTEM_ACTOR } from '../db/database.testkit';
import { evidence } from '../db/schema';
import { EvidenceService } from './evidence.service';
import { evidenceTestDatabase } from './evidence.testkit';

describe('evidence state mutations', () => {
  const db = evidenceTestDatabase();
  async function setup() {
    const tenant = await db.tenant();
    const [row] = await db.system().insert(evidence).values({
      ...tenant, chunkId: randomUUID(), quote: 'Test', location: { page: 1 }, createdBy: SYSTEM_ACTOR,
    }).returning({ id: evidence.id });
    return { ...tenant, id: row.id, actor: { type: 'researcher' as const, accountId: tenant.accountId } };
  }

  it('exclude active evidence, preserves linked claim review on restore', async () => {
    const { accountId, projectId, id, actor } = await setup();
    const foreign = await db.tenant();
    const [unrelated] = await db.rows<{ id: string }>(
      "INSERT INTO app.claim (account_id, project_id, statement, created_by) VALUES ($1, $2, 'foreign', $3) RETURNING id",
      [foreign.accountId, foreign.projectId, SYSTEM_ACTOR],
    );
    const [claim] = await db.rows<{ id: string }>(
      "INSERT INTO app.claim (account_id, project_id, statement, created_by) VALUES ($1, $2, 'claim', $3) RETURNING id",
      [accountId, projectId, SYSTEM_ACTOR],
    );
    await db.rows("INSERT INTO app.claim_evidence_link VALUES ($1, $2, $3, $4, 'supports', now(), $5)",
      [accountId, projectId, claim.id, id, SYSTEM_ACTOR]);
    const service = new EvidenceService(db.app(), knowledgeStub());
    await expect(service.changeStatus(accountId, projectId, id, actor, 'Excluded', 'duplicate'))
      .resolves.toMatchObject({ status: 'Excluded', statusReason: 'duplicate', rowVersion: 2 });
    await expect(service.changeStatus(accountId, projectId, id, actor, 'Excluded')).rejects.toMatchObject({ code: 'invalid_transition' });
    await expect(service.changeStatus(accountId, projectId, id, actor, 'Active')).resolves.toMatchObject({ status: 'Active', rowVersion: 3 });
    expect(await db.rows('SELECT needs_review FROM app.claim WHERE id = $1', [unrelated.id])).toEqual([{ needs_review: false }]);
    expect(await db.rows('SELECT needs_review, needs_review_reasons FROM app.claim WHERE id = $1', [claim.id]))
      .toEqual([{ needs_review: true, needs_review_reasons: [expect.objectContaining({ cause: 'evidence_excluded', sourceId: id })] }]);
  });

  it('restore needs trusted reference and archived project is read only', async () => {
    const { accountId, projectId, referenceId, id, actor } = await setup();
    const service = new EvidenceService(db.app(), knowledgeStub());
    await service.changeStatus(accountId, projectId, id, actor, 'Excluded');
    await db.rows("UPDATE replica.reference_state SET approval_status = 'Revoked' WHERE reference_id = $1", [referenceId]);
    await expect(service.changeStatus(accountId, projectId, id, actor, 'Active')).rejects.toMatchObject({ code: 'action_not_allowed_in_state' });
    await db.rows("UPDATE replica.project_state SET status = 'Archived' WHERE project_id = $1", [projectId]);
    await expect(service.changeStatus(accountId, projectId, id, actor, 'Active')).rejects.toMatchObject({ code: 'project_archived' });
  });
});
