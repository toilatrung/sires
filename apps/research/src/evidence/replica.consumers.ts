// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { ProjectLifecycleChangedMessage, ProjectReferenceChangedMessage, ReferenceDeletedMessage, ReferenceStatusChangedMessage } from '@sires/contracts';
import { applyReplica, type EventHandler, type TenantTransaction } from '@sires/platform';
import { and, eq, exists, sql } from 'drizzle-orm';
import { claim, claimEvidenceLink, evidence, projectReferenceScope, referenceState, type ClaimReviewReason } from '../db/schema';
import { lockProject, lockReferences } from '../db/scope-locks';
import { writeResearchStatusEvent } from './evidence.events';

const actor = { type: 'system', component: 'research-replica' } as const;

export async function flagClaimsForEvidence(
  tx: TenantTransaction,
  evidenceIds: readonly string[],
  accountId: string,
  reason: ClaimReviewReason,
) {
  if (evidenceIds.length === 0) return [];
  const ids = sql.join(evidenceIds.map((id) => sql`${id}::uuid`), sql`, `);
  const cause = JSON.stringify([{ cause: reason.cause, sourceType: reason.sourceType, sourceId: reason.sourceId }]);
  const entry = JSON.stringify([reason]);

  return tx.update(claim).set({
    needsReview: true,
    needsReviewReasons: sql`CASE WHEN ${claim.needsReviewReasons} @> ${cause}::jsonb THEN ${claim.needsReviewReasons} ELSE ${claim.needsReviewReasons} || ${entry}::jsonb END`,
  }).where(and(
    eq(claim.accountId, accountId),
    sql`(NOT (${claim.needsReviewReasons} @> ${cause}::jsonb) OR NOT ${claim.needsReview})`,
    exists(tx.select({ id: claimEvidenceLink.claimId }).from(claimEvidenceLink).where(and(
      eq(claimEvidenceLink.claimId, claim.id),
      eq(claimEvidenceLink.accountId, claim.accountId),
      eq(claimEvidenceLink.projectId, claim.projectId),
      sql`${claimEvidenceLink.evidenceId} IN (${ids})`,
    ))),
  )).returning();
}

export const researchReplicaHandler: EventHandler = {
  routingKeys: ['project.lifecycle_changed.*', 'reference.status_changed.*', 'reference.deleted', 'project_reference.changed'],
  async handle(event, tx) {
    const { accountId, aggregate, projectId } = event;
    switch (event.type) {
      case 'project.lifecycle_changed': {
        const data = event.data as ProjectLifecycleChangedMessage['data'];
        if (!projectId || !['Active', 'Archived'].includes(data.status)) throw new TypeError('Invalid project lifecycle event');
        await lockProject(tx, projectId);
        await applyReplica(tx, {
          table: 'project_state',
          key: { project_id: projectId },
          values: {
            account_id: accountId,
            status: data.status,
            deleted_at: data.change === 'deleted' ? event.occurredAt : null,
            purge_after: data.change === 'deleted' ? data.purgeAfter ?? null : null,
            synced_at: new Date().toISOString(),
          },
          version: aggregate.version,
        });
        break;
      }
      case 'project_reference.changed': {
        const data = event.data as ProjectReferenceChangedMessage['data'];
        if (!projectId) throw new TypeError('Missing projectId in selection event');
        await lockReferences(tx, [data.referenceId]);
        const [reference] = await tx.select({ approvalStatus: referenceState.approvalStatus }).from(referenceState)
          .where(and(eq(referenceState.referenceId, data.referenceId), eq(referenceState.accountId, accountId))).for('update');
        await applyReplica(tx, {
          table: 'project_reference_scope',
          key: { project_id: projectId, reference_id: data.referenceId },
          values: {
            account_id: accountId,
            status: reference?.approvalStatus === 'Deleted' ? 'Removed' : data.selectionStatus,
            synced_at: new Date().toISOString(),
          },
          version: aggregate.version,
        });
        break;
      }
      case 'reference.deleted': {
        const data = event.data as ReferenceDeletedMessage['data'];
        await updateReference(tx, accountId, data.referenceId, 'Deleted', aggregate.version, event.occurredAt);
        break;
      }
      case 'reference.status_changed': {
        const data = event.data as ReferenceStatusChangedMessage['data'];
        await updateReference(tx, accountId, data.objectId, data.toState, aggregate.version, event.occurredAt);
        break;
      }
    }
  },
};

async function updateReference(
  tx: TenantTransaction, accountId: string, referenceId: string, status: string, version: number, at: string,
): Promise<void> {
  await lockReferences(tx, [referenceId]);
  const result = await applyReplica(tx, {
    table: 'reference_state',
    key: { reference_id: referenceId },
    values: { account_id: accountId, approval_status: status, synced_at: new Date().toISOString() },
    version,
  });
  if (result !== 'applied' || (status !== 'Revoked' && status !== 'Deleted')) return;

  if (status === 'Deleted') {
    await tx.update(projectReferenceScope).set({ status: 'Removed', syncedAt: new Date() }).where(and(
      eq(projectReferenceScope.accountId, accountId),
      eq(projectReferenceScope.referenceId, referenceId),
    ));
  }

  const updatedEvidence = await tx.update(evidence)
    .set({ status: 'Stale', statusReason: status === 'Deleted' ? 'reference_deleted' : 'reference_revoked', updatedBy: actor })
    .where(and(eq(evidence.accountId, accountId), eq(evidence.referenceId, referenceId), eq(evidence.status, 'Active')))
    .returning();

  for (const row of updatedEvidence) {
    await writeResearchStatusEvent(tx, row, { objectType: 'evidence', fromState: 'Active', toState: 'Stale' }, actor);
  }
  if (status === 'Revoked') {
    await emitClaimReview(tx, updatedEvidence.map(({ id }) => id), accountId, {
      cause: 'reference_revoked', sourceType: 'reference', sourceId: referenceId, at,
    });
    return;
  }
  const flagged = new Map<string, typeof claim.$inferSelect>();
  for (const row of updatedEvidence) {
    const rows = await flagClaimsForEvidence(tx, [row.id], accountId, {
      cause: 'evidence_stale', sourceType: 'evidence', sourceId: row.id, at,
    });
    for (const linked of rows) flagged.set(linked.id, linked);
  }
  for (const linked of flagged.values()) {
    await writeResearchStatusEvent(tx, linked, { objectType: 'claim', approvalStatus: linked.approvalStatus }, actor);
  }
}

async function emitClaimReview(
  tx: TenantTransaction, evidenceIds: readonly string[], accountId: string, reason: ClaimReviewReason,
): Promise<void> {
  for (const row of await flagClaimsForEvidence(tx, evidenceIds, accountId, reason)) {
    await writeResearchStatusEvent(tx, row, { objectType: 'claim', approvalStatus: row.approvalStatus }, actor);
  }
}
