// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { ResearchInternal } from '@sires/contracts';
import { ProblemException, runIdempotent, type TenantDatabase, type TenantTransaction } from '@sires/platform';
import { and, eq, inArray } from 'drizzle-orm';
import type { DependencyScope, KnowledgeClient } from '../clients/knowledge.client';
import { evidence, projectReferenceScope, projectState, provenanceInput, referenceState } from '../db/schema';
import { lockProject, lockReferences } from '../db/scope-locks';
import { writeEvidenceAudit } from './evidence.events';
import { verifiedQuote } from './evidence.offsets';

type Operation = ResearchInternal.operations['createEvidenceBatch'];
export type EvidenceBatchInput = NonNullable<Operation['requestBody']>['content']['application/json'];
type WriteAck = Operation['responses'][201]['content']['application/json'];
type Rejected = NonNullable<WriteAck['rejected']>[number];
type Item = EvidenceBatchInput['items'][number];

export class EvidenceBatch {
  constructor(
    private readonly appDb: TenantDatabase,
    private readonly systemDb: TenantDatabase,
    private readonly knowledge: KnowledgeClient,
  ) {}

  async create(accountId: string, projectId: string, key: string, input: EvidenceBatchInput): Promise<WriteAck> {
    const response = await runIdempotent(this.appDb, {
      accountId, key, operation: 'createEvidenceBatch', body: { ...input, projectId },
    }, async (tx) => ({
      status: 201,
      body: await this.write(tx, accountId, projectId, input),
    }));
    return response.body as WriteAck;
  }

  private async write(tx: TenantTransaction, accountId: string, projectId: string, input: EvidenceBatchInput): Promise<WriteAck> {
    await lockProject(tx, projectId);
    const [project] = await tx.select().from(projectState).where(and(eq(projectState.projectId, projectId), eq(projectState.accountId, accountId)));
    if (!project || project.deletedAt) throw new ProblemException('not_found');
    const { meta, items } = input;
    const actor = meta.provenance.createdBy;
    if (actor.type !== 'agent' || actor.agentRunId !== meta.agentRunId) throw new ProblemException('validation_failed');
    if (items.length === 0) return { refs: [], rejected: [] };
    if (project.status === 'Archived') {
      return { refs: [], rejected: items.map((_, index) => ({ index, code: 'project_archived' })) };
    }

    const referenceIds = [...new Set(items.map(({ referenceId }) => referenceId))];
    await lockReferences(tx, referenceIds);
    const references = await this.systemDb.select({
      id: referenceState.referenceId, accountId: referenceState.accountId, status: referenceState.approvalStatus,
    }).from(referenceState).where(inArray(referenceState.referenceId, referenceIds));
    const byReference = new Map(references.map((row) => [row.id, row]));
    const selected = new Set((await tx.select({ id: projectReferenceScope.referenceId }).from(projectReferenceScope)
      .where(and(eq(projectReferenceScope.accountId, accountId), eq(projectReferenceScope.projectId, projectId),
        eq(projectReferenceScope.status, 'Active'), inArray(projectReferenceScope.referenceId, referenceIds)))).map(({ id }) => id));

    const rejected: Rejected[] = [];
    const candidates: { item: Item; index: number }[] = [];
    for (const [index, item] of items.entries()) {
      const reference = byReference.get(item.referenceId);
      if (reference && reference.accountId !== accountId) {
        await writeEvidenceAudit(tx, { id: item.referenceId, accountId, projectId }, {
          action: 'evidence.cross_account_denied', objectType: 'reference',
        }, actor);
        rejected.push({ index, code: 'not_found' });
      } else if (reference?.status !== 'Trusted' || !selected.has(item.referenceId)) {
        rejected.push({ index, code: 'reference_not_trusted', message: 'Tài liệu nguồn phải được tin cậy và đang được chọn cho dự án.' });
      } else {
        candidates.push({ index, item });
      }
    }

    const refs: WriteAck['refs'] = [];
    if (candidates.length === 0) return { refs, rejected };
    const valid = await this.verifyCandidates(candidates, rejected, { accountId, projectId });
    const persistedProvenance = {
      ...meta.provenance,
      inputs: meta.provenance.inputs.map((source) => ({ ...source, version: source.version ?? null })),
    };
    for (const { item, quote, location } of valid) {
      const [saved] = await tx.insert(evidence).values({
        accountId, projectId, referenceId: item.referenceId, chunkId: item.chunkId, quote, location,
        retrievalQuery: item.retrievalQuery, relevanceScore: item.relevanceScore,
        taskId: item.taskId, createdByAgentRunId: meta.agentRunId, createdBy: actor, provenance: persistedProvenance,
      }).returning({ id: evidence.id, rowVersion: evidence.rowVersion });
      if (meta.provenance.inputs.length > 0) {
        await tx.insert(provenanceInput).values(meta.provenance.inputs.map((source) => ({
          accountId, dependentType: 'evidence' as const, dependentId: saved.id,
          inputType: source.type, inputId: source.id, inputVersion: source.version,
        }))).onConflictDoNothing();
      }
      refs.push({ type: 'evidence', id: saved.id, version: saved.rowVersion });
    }
    return { refs, rejected: rejected.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)) };
  }

  private async verifyCandidates(
    candidates: { item: Item; index: number }[],
    rejected: Rejected[],
    scope: DependencyScope,
  ) {
    try {
      const { items: chunks, notFound } = await this.knowledge.getChunks({
        chunkIds: [...new Set(candidates.map(({ item }) => item.chunkId))],
      }, scope);
      const byChunk = new Map(chunks.map((chunk) => [chunk.chunkId, chunk]));
      const present = candidates.flatMap(({ item, index }) => {
        const chunk = byChunk.get(item.chunkId);
        if (chunk?.referenceId === item.referenceId && !notFound?.includes(item.chunkId)) return [{ item, index, chunk }];
        rejected.push({ index, code: 'not_found' });
        return [];
      }, scope);
      if (present.length === 0) return [];
      const { items: verifications } = await this.knowledge.verifyQuotes({
        items: present.map(({ item }) => ({ chunkId: item.chunkId, quote: item.quote })),
      });
      if (verifications.length !== present.length) throw new RangeError('Unexpected Knowledge verification count');

      return present.flatMap(({ item, index, chunk }, offset) => {
        const verification = verifications[offset];
        if (verification.chunkId !== item.chunkId || typeof verification.found !== 'boolean') {
          throw new RangeError('Unexpected Knowledge verification result');
        }
        if (!verification.found) {
          rejected.push({ index, code: 'validation_failed', message: 'Không tìm thấy trích dẫn trong đoạn nguồn.' });
          return [];
        }
        const location = verification.location;
        if (!location || location.page === undefined) throw new RangeError('Missing verified quote location');
        const quote = verifiedQuote(chunk, { ...location, page: location.page });
        return [{ item, quote, location: { ...location, page: location.page } }];
      });
    } catch (cause) {
      throw new ProblemException('internal_error', { cause });
    }
  }
}
