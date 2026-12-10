// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { PublicApi } from '@sires/contracts';
import type { ActorRef, TenantTransaction } from '@sires/platform';

export type Workflow = PublicApi.components['schemas']['Workflow'];
export type WorkflowStatus = Workflow['status'];
export type WorkflowType = Workflow['type'];
export type WorkflowStep = PublicApi.components['schemas']['WorkflowStep'];
export type RecoveryDecision = PublicApi.components['schemas']['RecoveryDecision'];

export interface WorkflowScope {
  accountId: string;
  actor: ActorRef;
  projectId?: string;
}

export interface WorkflowRun {
  accountId: string;
  workflowId: string;
  stepId: string;
  agentRunId: string;
}

export interface CreateWorkflow {
  id?: string;
  projectId: string;
  type: WorkflowType;
  taskId?: string;
  planVersionId?: string;
  activationId?: string;
  idempotencyKey: string;
  subject?: { type: 'claim' | 'artifact'; id: string };
  scholarLimit?: number;
  steps: ReadonlyArray<{ description: string; assignedAgent?: string }>;
}

export interface WorkflowDispatch {
  dispatch(
    tx: TenantTransaction,
    input: {
      workflow: Workflow;
      step: WorkflowStep;
      agentRunId: string;
      recovery: boolean;
    },
  ): Promise<'accepted' | 'agent_not_ready'>;
}

export interface WorkflowEngine {
  create(scope: WorkflowScope, input: CreateWorkflow): Promise<Workflow>;
  attachRun(tx: TenantTransaction, ref: WorkflowRun, recovery: boolean): Promise<void>;
  startRun(ref: WorkflowRun, at?: Date, leaseOwner?: string): Promise<boolean>;
  heartbeat(ref: WorkflowRun, at?: Date): Promise<boolean>;
  completeRun(ref: WorkflowRun, output: Record<string, unknown>, refs?: readonly unknown[]): Promise<boolean>;
  sweep(at?: Date): Promise<number>;
}

/** Token tiêm phụ thuộc của Nest cho {@link WorkflowEngine}: `@Inject(WORKFLOW_ENGINE) engine: WorkflowEngine`. */
export const WORKFLOW_ENGINE = Symbol('orchestration.WorkflowEngine');
export const WORKFLOW_DISPATCH = Symbol('orchestration.WorkflowDispatch');
