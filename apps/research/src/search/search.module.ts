// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Controller, Get, Inject, Module, Query, UseGuards } from '@nestjs/common';
import type { ResearchInternal } from '@sires/contracts';
import {
  InternalCallers, ProblemException, ServiceAuth, ServiceAuthGuard, type ServiceAuthContext, type TenantDatabase, withAccountTransaction,
} from '@sires/platform';
import { sql } from 'drizzle-orm';
import { APP_DB } from '../db/database.module';
import { parseId, parseLimit } from '../evidence/evidence.controller';

type SearchResponse = ResearchInternal.operations['searchResearch']['responses'][200]['content']['application/json'];
type SearchRow = { objectId: string; projectId: string; title: string; score: number };

export function searchResearch(
  db: TenantDatabase, accountId: string, q: string, projectId: string | undefined, limit: number,
): Promise<SearchResponse> {
  return withAccountTransaction(db, accountId, async (tx) => {
    const { rows } = await tx.execute<SearchRow>(sql`
      SELECT artifact.id AS "objectId", artifact.project_id AS "projectId", artifact.title,
             ts_rank(artifact.search_tsv, query.value) AS score
      FROM app.artifact AS artifact
      LEFT JOIN replica.project_state AS project
        ON project.project_id = artifact.project_id AND project.account_id = artifact.account_id
      CROSS JOIN plainto_tsquery('app.sires_simple', ${q}) AS query(value)
      WHERE artifact.account_id = ${accountId}
        AND project.deleted_at IS NULL
        AND artifact.search_tsv @@ query.value
        ${projectId ? sql`AND artifact.project_id = ${projectId}` : sql.empty()}
      ORDER BY score DESC, artifact.id DESC
      LIMIT ${limit}
    `);
    return { items: rows.map((row) => ({ objectType: 'artifact', ...row })) };
  });
}

@Controller('internal/search')
@UseGuards(ServiceAuthGuard)
@InternalCallers('gateway')
export class SearchController {
  constructor(@Inject(APP_DB) private readonly db: TenantDatabase) {}

  @Get()
  search(
    @ServiceAuth() auth: ServiceAuthContext,
    @Query('q') q: string,
    @Query('projectId') projectId?: string,
    @Query('limit') limit?: string,
  ) {
    if (!auth?.accountId) throw new ProblemException('invalid_service_token');
    if (typeof q !== 'string' || q.trim().length === 0 || q.length > 200) throw new ProblemException('validation_failed');
    if (auth.projectId && projectId && auth.projectId !== projectId) throw new ProblemException('not_found');
    const scope = auth.projectId ?? projectId;
    return searchResearch(this.db, auth.accountId, q, scope === undefined ? undefined : parseId(scope), parseLimit(limit));
  }
}

@Module({ controllers: [SearchController] })
export class SearchModule {}
