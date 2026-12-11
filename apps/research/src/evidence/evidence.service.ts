// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { InvalidTransitionError, ProblemException, type ActorRef, type TenantDatabase, type TenantTransaction, withAccountTransaction } from '@sires/platform';
import type { PublicApi } from '@sires/contracts';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import type { KnowledgeClient } from '../clients/knowledge.client';
import { evidence, projectReferenceScope, projectState, referenceState, type EvidenceStatus } from '../db/schema';
import { lockProject, lockReferences } from '../db/scope-locks';
import { writeEvidenceAudit, writeResearchStatusEvent } from './evidence.events';
import { assertEvidenceTransition } from './evidence.rules';
import { flagClaimsForEvidence } from './replica.consumers';

type Evidence = PublicApi.components['schemas']['Evidence'];
type RetrievalRequest = PublicApi.components['schemas']['EvidenceRetrievalRequest'];
type RetrievalResult = PublicApi.components['schemas']['EvidenceRetrievalResult'];
type Row = typeof evidence.$inferSelect;

export interface EvidencePageOptions {
  referenceId?: string;
  taskId?: string;
  status?: EvidenceStatus;
  cursor?: string;
  limit: number;
}

export async function findProject(tx: TenantTransaction, accountId: string, projectId: string, writable = false) {
  if (writable) await lockProject(tx, projectId);
  const [project] = await tx.select().from(projectState)
    .where(and(eq(projectState.accountId, accountId), eq(projectState.projectId, projectId)));
  if (!project || project.deletedAt) throw new ProblemException('not_found');
  if (writable && project.status === 'Archived') throw new ProblemException('project_archived');
  return project;
}

type WireProvenance = NonNullable<Evidence['provenance']>;

function readProvenance(stored: Row['provenance']): Evidence['provenance'] {
  if (stored === null) return null;
  const value = stored as WireProvenance;
  return {
    ...value,
    inputs: value.inputs.map(({ version, ...input }) => version == null ? input : { ...input, version }),
  };
}

export function toEvidence(row: Row): Evidence {
  return {
    id: row.id,
    accountId: row.accountId,
    projectId: row.projectId,
    referenceId: row.referenceId,
    chunkId: row.chunkId,
    quote: row.quote,
    location: row.location,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy as Evidence['createdBy'],
    rowVersion: row.rowVersion,
    provenance: readProvenance(row.provenance),
    ...(row.statusReason === null ? {} : { statusReason: row.statusReason }),
    ...(row.retrievalQuery === null ? {} : { retrievalQuery: row.retrievalQuery }),
    ...(row.relevanceScore === null ? {} : { relevanceScore: row.relevanceScore }),
    ...(row.taskId === null ? {} : { taskId: row.taskId }),
    ...(row.createdByAgentRunId === null ? {} : { createdByAgentRunId: row.createdByAgentRunId }),
    ...(row.updatedAt === null ? {} : { updatedAt: row.updatedAt.toISOString() }),
    ...(row.updatedBy === null ? {} : { updatedBy: row.updatedBy as Evidence['updatedBy'] }),
  };
}

export class EvidenceService {
  constructor(private readonly db: TenantDatabase, private readonly knowledge: KnowledgeClient) {}

  list(accountId: string, projectId: string, options: EvidencePageOptions) {
    return withAccountTransaction(this.db, accountId, async (tx) => {
      await findProject(tx, accountId, projectId);
      const rows = await tx.select().from(evidence).where(and(
        eq(evidence.accountId, accountId), eq(evidence.projectId, projectId),
        options.referenceId ? eq(evidence.referenceId, options.referenceId) : undefined,
        options.taskId ? eq(evidence.taskId, options.taskId) : undefined,
        options.status ? eq(evidence.status, options.status) : undefined,
        options.cursor ? lt(evidence.id, options.cursor) : undefined,
      )).orderBy(desc(evidence.id)).limit(options.limit + 1);
      return {
        items: rows.slice(0, options.limit).map(toEvidence),
        nextCursor: rows.length > options.limit ? rows[options.limit - 1].id : null,
      };
    });
  }

  async retrieve(accountId: string, projectId: string, actor: ActorRef, input: RetrievalRequest): Promise<RetrievalResult> {
    await withAccountTransaction(this.db, accountId, (tx) => findProject(tx, accountId, projectId, input.persist));
    let result: Awaited<ReturnType<KnowledgeClient['retrieveEvidence']>>;
    try {
      result = await this.knowledge.retrieveEvidence({
        query: input.query,
        topK: input.topK ?? 8,
        ...(input.referenceIds === undefined ? {} : { referenceIds: input.referenceIds }),
        ...(input.taskId === undefined ? {} : { taskId: input.taskId }),
      }, { accountId, projectId });
    } catch (cause) {
      throw new ProblemException('internal_error', { cause });
    }
    return withAccountTransaction(this.db, accountId, async (tx) => {
      await findProject(tx, accountId, projectId, input.persist);
      const requested = input.referenceIds ? new Set(input.referenceIds) : undefined;
      const candidates = (result.candidates ?? []).filter((candidate) =>
        candidate.referenceId && candidate.chunkId && typeof candidate.quote === 'string' &&
        candidate.location?.page !== undefined && (!requested || requested.has(candidate.referenceId)),
      );
      const referenceIds = [...new Set(candidates.flatMap(({ referenceId }) => referenceId ? [referenceId] : []))];
      if (input.persist) await lockReferences(tx, referenceIds);
      const allowed = new Set(referenceIds.length === 0 ? [] :
        (await tx.select({ id: referenceState.referenceId }).from(referenceState)
          .innerJoin(projectReferenceScope, and(
            eq(projectReferenceScope.referenceId, referenceState.referenceId),
            eq(projectReferenceScope.accountId, accountId),
            eq(projectReferenceScope.projectId, projectId),
            eq(projectReferenceScope.status, 'Active'),
          ))
          .where(and(eq(referenceState.accountId, accountId), eq(referenceState.approvalStatus, 'Trusted'),
            inArray(referenceState.referenceId, referenceIds)))).map(({ id }) => id));
      const accepted: NonNullable<RetrievalResult['candidates']> = [];
      for (const candidate of candidates) {
        const { referenceId, chunkId, location, quote, relevanceScore } = candidate;
        if (!referenceId || !allowed.has(referenceId) || !chunkId || typeof quote !== 'string' || location?.page === undefined) continue;
        const output = { referenceId, chunkId, location, quote, relevanceScore };
        if (!input.persist) {
          accepted.push(output);
          continue;
        }
        const [saved] = await tx.insert(evidence).values({
          accountId, projectId, referenceId, chunkId, quote, location: { ...location, page: location.page },
          retrievalQuery: input.query, relevanceScore, taskId: input.taskId, createdBy: actor, provenance: null,
        }).returning({ id: evidence.id });
        accepted.push({ ...output, evidenceId: saved.id });
      }
      return { query: result.query ?? input.query, embeddingModel: result.embeddingModel, candidates: accepted };
    });
  }

  changeStatus(
    accountId: string, projectId: string, id: string, actor: ActorRef, to: 'Active' | 'Excluded', reason?: string,
  ) {
    return withAccountTransaction(this.db, accountId, async (tx) => {
      await findProject(tx, accountId, projectId, true);
      const scope = and(eq(evidence.id, id), eq(evidence.projectId, projectId), eq(evidence.accountId, accountId));
      const [current] = await tx.select({ referenceId: evidence.referenceId }).from(evidence).where(scope);
      if (!current) throw new ProblemException('not_found');
      await lockReferences(tx, [current.referenceId]);
      const [row] = await tx.select().from(evidence).where(scope).for('update');
      if (!row) throw new ProblemException('not_found');
      try {
        assertEvidenceTransition(row.status, to);
      } catch (error) {
        if (!(error instanceof InvalidTransitionError)) throw error;
        throw new ProblemException('invalid_transition', { currentState: row.status });
      }
      if (to === 'Active') {
        const [reference] = await tx.select({ status: referenceState.approvalStatus }).from(referenceState)
          .where(and(eq(referenceState.referenceId, row.referenceId), eq(referenceState.accountId, accountId)));
        if (reference?.status !== 'Trusted') throw new ProblemException('action_not_allowed_in_state', { currentState: row.status });
      }
      const [updated] = await tx.update(evidence)
        .set({ status: to, statusReason: to === 'Excluded' ? reason ?? null : null, updatedBy: actor })
        .where(scope).returning();
      await writeResearchStatusEvent(tx, updated, { objectType: 'evidence', fromState: row.status, toState: to }, actor);
      await writeEvidenceAudit(tx, updated, {
        action: to === 'Excluded' ? 'evidence.excluded' : 'evidence.restored',
        objectType: 'evidence', fromState: row.status, toState: to,
      }, actor);
      if (to === 'Excluded') {
        const claims = await flagClaimsForEvidence(tx, [id], accountId, {
          cause: 'evidence_excluded', sourceType: 'evidence', sourceId: id, at: (updated.updatedAt ?? new Date()).toISOString(),
        });
        for (const claim of claims) {
          await writeResearchStatusEvent(tx, claim, { objectType: 'claim', approvalStatus: claim.approvalStatus }, actor);
        }
      }
      return toEvidence(updated);
    });
  }
}
