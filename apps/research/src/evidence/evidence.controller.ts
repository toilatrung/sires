// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  serviceTokenClaimsSchema, InternalCallers, isUuid, parseIdempotencyKey, ProblemException,
  ServiceAuth, ServiceAuthGuard, type ServiceAuthContext,
} from '@sires/platform';
import { EvidenceBatch, type EvidenceBatchInput } from './evidence.batch';
import { EvidenceContext } from './evidence.context';
import { EvidenceService } from './evidence.service';

export function parseId(value: string): string {
  if (typeof value !== 'string' || !isUuid(value)) throw new ProblemException('validation_failed');
  return value;
}

export function parseLimit(value: string | undefined): number {
  if (value === undefined) return 50;
  if (!/^\d+$/.test(value) || !Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 200) {
    throw new ProblemException('validation_failed');
  }
  return Number(value);
}

function requestAccount(auth: ServiceAuthContext | undefined, projectId: string): string {
  if (!auth?.accountId || (auth.projectId && auth.projectId !== projectId)) throw new ProblemException('not_found');
  return auth.accountId;
}

@Controller('projects/:projectId/evidence')
@UseGuards(ServiceAuthGuard)
@InternalCallers('gateway')
export class EvidenceController {
  constructor(
    @Inject(EvidenceService) private readonly evidence: EvidenceService,
    @Inject(EvidenceContext) private readonly context: EvidenceContext,
  ) {}

  @Get()
  list(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Query('referenceId') referenceId?: string,
    @Query('taskId') taskId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    if (status !== undefined && status !== 'Active' && status !== 'Excluded' && status !== 'Stale') {
      throw new ProblemException('validation_failed');
    }
    return this.evidence.list(requestAccount(auth, projectId), parseId(projectId), {
      referenceId: referenceId === undefined ? undefined : parseId(referenceId),
      taskId: taskId === undefined ? undefined : parseId(taskId),
      status,
      limit: parseLimit(limit),
      cursor: cursor === undefined ? undefined : parseId(cursor),
    });
  }

  @Post('retrievals')
  @HttpCode(200)
  retrieve(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Body() input: Parameters<EvidenceService['retrieve']>[3],
  ) {
    if (typeof input?.query !== 'string' || input.query.trim().length === 0 ||
        (input.topK !== undefined && (!Number.isInteger(input.topK) || input.topK < 1 || input.topK > 50)) ||
        (input.persist !== undefined && typeof input.persist !== 'boolean') ||
        (input.taskId !== undefined && !isUuid(input.taskId)) ||
        (input.referenceIds !== undefined && (!Array.isArray(input.referenceIds) || !input.referenceIds.every(isUuid)))) {
      throw new ProblemException('validation_failed');
    }
    return this.evidence.retrieve(requestAccount(auth, projectId), parseId(projectId), auth.actor, input);
  }

  @Get(':evidenceId')
  get(@ServiceAuth() auth: ServiceAuthContext, @Param('projectId') projectId: string, @Param('evidenceId') id: string) {
    return this.context.get(requestAccount(auth, projectId), parseId(projectId), parseId(id));
  }

  @Post(':evidenceId/exclude')
  @HttpCode(200)
  exclude(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Param('evidenceId') id: string,
    @Body('reason') reason?: string,
  ) {
    if (reason !== undefined && typeof reason !== 'string') throw new ProblemException('validation_failed');
    return this.evidence.changeStatus(requestAccount(auth, projectId), parseId(projectId), parseId(id), auth.actor, 'Excluded', reason);
  }

  @Post(':evidenceId/restore')
  @HttpCode(200)
  restore(@ServiceAuth() auth: ServiceAuthContext, @Param('projectId') projectId: string, @Param('evidenceId') id: string) {
    return this.evidence.changeStatus(requestAccount(auth, projectId), parseId(projectId), parseId(id), auth.actor, 'Active');
  }
}

@Controller('internal/projects/:projectId/evidence')
@UseGuards(ServiceAuthGuard)
@InternalCallers('orchestration')
export class EvidenceBatchController {
  constructor(@Inject(EvidenceBatch) private readonly batch: EvidenceBatch) {}

  @Post()
  create(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: EvidenceBatchInput,
  ) {
    const meta = input?.meta;
    if (!meta || !isUuid(meta.agentRunId) || !Number.isInteger(meta.outputIndex) ||
        !serviceTokenClaimsSchema.shape.act.safeParse(meta.provenance?.createdBy).success ||
        !Array.isArray(meta.provenance.inputs) || !meta.provenance.inputs.every((item) =>
          item && typeof item.type === 'string' && isUuid(item.id) && (item.version === undefined || Number.isInteger(item.version))) ||
        !Array.isArray(input.items) || input.items.length > 100 || !input.items.every((item) =>
          item && isUuid(item.referenceId) && isUuid(item.chunkId) && typeof item.quote === 'string' &&
          (item.taskId === undefined || isUuid(item.taskId)) &&
          (item.retrievalQuery === undefined || typeof item.retrievalQuery === 'string') &&
          (item.relevanceScore === undefined || Number.isFinite(item.relevanceScore)))) {
      throw new ProblemException('validation_failed');
    }
    return this.batch.create(requestAccount(auth, projectId), parseId(projectId), parseIdempotencyKey(key), input);
  }
}
