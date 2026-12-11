// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { PublicApi } from '@sires/contracts';
import { ProblemException, withAccountTransaction, type TenantDatabase } from '@sires/platform';
import { and, eq, inArray } from 'drizzle-orm';
import type { KnowledgeClient } from '../clients/knowledge.client';
import type { LibraryClient } from '../clients/library.client';
import { artifactVersion, claim, claimEvidenceLink, evidence, provenanceInput } from '../db/schema';
import { quoteContext } from './evidence.offsets';
import { findProject, toEvidence } from './evidence.service';

export class EvidenceContext {
  constructor(
    private readonly db: TenantDatabase,
    private readonly knowledge: KnowledgeClient,
    private readonly library: LibraryClient,
  ) {}

  async get(accountId: string, projectId: string, id: string): Promise<PublicApi.components['schemas']['EvidenceInContext']> {
    const { row, claimIds, artifactVersions } = await withAccountTransaction(this.db, accountId, async (tx) => {
      await findProject(tx, accountId, projectId);
      const [row] = await tx.select().from(evidence).where(and(
        eq(evidence.accountId, accountId), eq(evidence.projectId, projectId), eq(evidence.id, id),
      ));
      if (!row) throw new ProblemException('not_found');

      const claims = await tx.select({ id: claim.id, versionId: claim.artifactVersionId }).from(claimEvidenceLink)
        .innerJoin(claim, and(eq(claim.id, claimEvidenceLink.claimId), eq(claim.accountId, accountId), eq(claim.projectId, projectId)))
        .where(and(eq(claimEvidenceLink.evidenceId, id), eq(claimEvidenceLink.accountId, accountId), eq(claimEvidenceLink.projectId, projectId)))
        .orderBy(claim.id);
      const inputs = await tx.select({ id: provenanceInput.dependentId }).from(provenanceInput).where(and(
        eq(provenanceInput.accountId, accountId), eq(provenanceInput.inputType, 'evidence'),
        eq(provenanceInput.inputId, id), eq(provenanceInput.dependentType, 'artifact_version'),
      ));
      const ids = [...new Set([...inputs.map((input) => input.id), ...claims.flatMap(({ versionId }) => versionId ? [versionId] : [])])];
      const artifactVersions = ids.length === 0 ? [] :
        await tx.select({ id: artifactVersion.id, artifactId: artifactVersion.artifactId }).from(artifactVersion)
          .where(and(eq(artifactVersion.accountId, accountId), eq(artifactVersion.projectId, projectId), inArray(artifactVersion.id, ids)))
          .orderBy(artifactVersion.id);
      return { row, claimIds: claims.map((linked) => linked.id), artifactVersions };
    });

    const scope = { accountId, projectId };
    const [chunkResult, referenceResult] = await Promise.allSettled([
      this.knowledge.getChunks({ chunkIds: [row.chunkId] }, scope),
      this.library.lookupReferences({ referenceIds: [row.referenceId] }, scope),
    ]);
    const chunk = chunkResult.status === 'fulfilled' && Array.isArray(chunkResult.value?.items) &&
      !chunkResult.value.notFound?.includes(row.chunkId)
      ? chunkResult.value.items.find((item) => item?.chunkId === row.chunkId &&
        item.referenceId === row.referenceId && typeof item.text === 'string')
      : undefined;
    const reference = referenceResult.status === 'fulfilled' && Array.isArray(referenceResult.value?.items) &&
      !referenceResult.value.notFound?.includes(row.referenceId)
      ? referenceResult.value.items.find((item) => item?.id === row.referenceId && item.accountId === accountId)
      : undefined;
    return {
      ...toEvidence(row),
      ...(chunk ? quoteContext(chunk, row.location, row.quote) : undefined),
      ...(reference ? { reference } : undefined),
      linkedClaimIds: claimIds,
      linkedArtifactVersions: artifactVersions.map((version) => ({ type: 'artifact_version', ...version })),
      manuscriptUsages: [],
    };
  }
}
