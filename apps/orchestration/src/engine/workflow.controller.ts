// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import {
  formatEtag,
  InternalCallers,
  isUuid,
  ProblemException,
  ServiceAuth,
  ServiceAuthGuard,
  type ServiceAuthContext,
} from '@sires/platform';
import { workflowStateMachine } from '../domain/state-machines';
import type { RecoveryDecision, Workflow, WorkflowScope, WorkflowType } from './workflow-engine';
import { WorkflowEngineService } from './workflow-engine.service';

type Reply = { header(name: string, value: string): void };
const WORKFLOW_TYPES: readonly WorkflowType[] = [
  'plan_proposal',
  'task_execution',
  'discovery',
  'reference_processing',
  'indexing',
  'synthesis',
  'verification',
  'manuscript_edit',
  'diagram',
  'readiness_semantic',
  'deliberation',
  'recovery',
];

function invalid(field: string): never {
  throw new ProblemException('validation_failed', {
    errors: [{ field, code: 'invalid_format', message: 'Giá trị không hợp lệ' }],
  });
}

function uuid(value: string, field: string): string {
  return isUuid(value) ? value.toLowerCase() : invalid(field);
}

function scope(auth?: ServiceAuthContext): WorkflowScope {
  if (
    auth?.actor.type !== 'researcher' ||
    !auth.accountId ||
    !auth.actor.accountId ||
    auth.actor.accountId.toLowerCase() !== auth.accountId.toLowerCase()
  ) {
    throw new ProblemException('caller_not_allowed');
  }
  return { accountId: auth.accountId.toLowerCase(), projectId: auth.projectId?.toLowerCase(), actor: auth.actor };
}

function bodyObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid('body');
  return body as Record<string, unknown>;
}

function etag(reply: Reply, workflow: Workflow): Workflow {
  reply.header('ETag', formatEtag(workflow.rowVersion));
  return workflow;
}

@Controller('workflows')
@UseGuards(ServiceAuthGuard)
@InternalCallers('gateway')
export class WorkflowController {
  constructor(@Inject(WorkflowEngineService) private readonly engine: WorkflowEngineService) {}

  @Get()
  list(
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Query()
    query: {
      limit?: string;
      type?: string;
      status?: string | string[];
      projectId?: string;
      taskId?: string;
      cursor?: string;
    },
  ) {
    const limit = Number(query.limit ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) return invalid('limit');
    const type = query.type as WorkflowType | undefined;
    if (type !== undefined && !WORKFLOW_TYPES.includes(type)) return invalid('type');
    const statusValues = Array.isArray(query.status) ? query.status : query.status?.split(',');
    const statuses = statusValues?.map(
      (status) => workflowStateMachine.states.find((value) => value === status) ?? invalid('status'),
    );
    const request = scope(auth);
    const projectId = query.projectId === undefined ? request.projectId : uuid(query.projectId, 'projectId');
    if (request.projectId && request.projectId !== projectId) throw new ProblemException('caller_not_allowed');
    return this.engine.list(request.accountId, {
      projectId,
      taskId: query.taskId === undefined ? undefined : uuid(query.taskId, 'taskId'),
      after: query.cursor === undefined ? undefined : uuid(query.cursor, 'cursor'),
      type,
      statuses,
      limit,
    });
  }

  @Get(':workflowId')
  async get(
    @Param('workflowId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    const request = scope(auth);
    return etag(reply, await this.engine.get(request.accountId, uuid(id, 'workflowId'), request.projectId));
  }

  @Post(':workflowId/pause')
  @HttpCode(200)
  async pause(
    @Param('workflowId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return etag(
      reply,
      await this.engine.applyAction(scope(auth), uuid(id, 'workflowId'), 'pauseWorkflow', key, version),
    );
  }

  @Post(':workflowId/resume')
  @HttpCode(200)
  async resume(
    @Param('workflowId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return etag(
      reply,
      await this.engine.applyAction(scope(auth), uuid(id, 'workflowId'), 'resumeWorkflow', key, version),
    );
  }

  @Post(':workflowId/cancel')
  @HttpCode(200)
  async cancel(
    @Param('workflowId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') version: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    const reason = body === undefined ? undefined : bodyObject(body).reason;
    if (reason !== undefined && typeof reason !== 'string') return invalid('reason');
    return etag(
      reply,
      await this.engine.applyAction(scope(auth), uuid(id, 'workflowId'), 'cancelWorkflow', key, version, { reason }),
    );
  }

  @Post(':workflowId/recovery-decision')
  @HttpCode(200)
  async recover(
    @Param('workflowId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') version: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    const { decision, stepId } = bodyObject(body);
    if (decision !== 'continue' && decision !== 'rerun_step' && decision !== 'cancel') return invalid('decision');
    if (stepId !== undefined && typeof stepId !== 'string') return invalid('stepId');
    if (decision === 'rerun_step' && stepId === undefined) return invalid('stepId');
    const input: RecoveryDecision = { decision, stepId: stepId === undefined ? undefined : uuid(stepId, 'stepId') };
    return etag(
      reply,
      await this.engine.applyAction(scope(auth), uuid(id, 'workflowId'), 'decideWorkflowRecovery', key, version, input),
    );
  }
}
