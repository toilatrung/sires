// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Bản sao trạng thái workflow (PID-00044 S07, H1): workspace không gọi orchestration mà nghe workflow.created, workflow.status_changed và giữ
// trạng thái mới nhất của từng workflow. Phần ghi chạy trong giao dịch inbox (_system), phần đọc là cổng ActiveWorkflows của
// module project (_app, RLS).

import { Logger } from '@nestjs/common';
import type { PublicApi, WorkflowStatusChangedMessage } from '@sires/contracts';
import { applyReplica, type EventEnvelope, type EventHandler, type TenantTransaction } from '@sires/platform';
import { and, count, eq, inArray } from 'drizzle-orm';
import { workflowState } from '../db/schema';
import { ACTIVE_WORKFLOW_STATUSES, type ActiveWorkflows } from '../projects/active-workflows';

const logger = new Logger('WorkflowReplica');

type WorkflowStatus = PublicApi.components['schemas']['WorkflowStatus'];

/** Mọi trạng thái Workflow (PRD 18.2). Record theo type của hợp đồng: thiếu hay thừa trạng thái thì không biên dịch được. */
const WORKFLOW_STATUSES: Record<WorkflowStatus, true> = {
  Created: true, Running: true, 'Waiting for User': true, Paused: true, Interrupted: true, Succeeded: true, Failed: true, Cancelled: true,
};

const isWorkflowStatus = (value: unknown): value is WorkflowStatus => typeof value === 'string' && Object.hasOwn(WORKFLOW_STATUSES, value);

/** Ghi trạng thái của workflow; version không lớn hơn bản đang giữ thì bỏ (EC19). */
const applyStatus = (tx: TenantTransaction, event: EventEnvelope, projectId: string, status: WorkflowStatus) =>
  applyReplica(tx, {
    table: 'workflow_state',
    key: { workflow_id: event.aggregate.id },
    values: { account_id: event.accountId, project_id: projectId, status, synced_at: new Date() },
    version: event.aggregate.version,
  });

/**
 * Workflow vừa tạo ở Created và orchestration không phát workflow.status_changed cho trạng thái đầu (QC PR #187). Đến sau
 * workflow.status_changed thì version nhỏ hơn, bị bỏ.
 */
export const workflowCreatedHandler: EventHandler = {
  routingKeys: ['workflow.created'],
  async handle(event, tx) {
    if (!event.projectId) {
      logger.warn({ event_id: event.id, workflow_id: event.aggregate.id }, 'workflow.created thiếu projectId, bỏ qua');
      return;
    }
    await applyStatus(tx, event, event.projectId, 'Created');
  },
};

/** Ghi trạng thái đích của workflow. */
export const workflowStatusHandler: EventHandler = {
  routingKeys: ['workflow.status_changed.*'],
  async handle(event, tx) {
    const { toState } = event.data as Partial<WorkflowStatusChangedMessage['data']>;
    if (!event.projectId || !isWorkflowStatus(toState)) {
      // Không ném lỗi: message được xác nhận, không giao lại mãi (EC24); bản sao giữ trạng thái đã biết.
      logger.warn({ event_id: event.id, workflow_id: event.aggregate.id }, 'workflow.status_changed thiếu projectId hoặc toState không phải trạng thái Workflow, bỏ qua');
      return;
    }
    await applyStatus(tx, event, event.projectId, toState);
  },
};

/** Cổng kiểm Workflow hoạt động đọc bản sao. */
export const replicaActiveWorkflows: ActiveWorkflows = {
  async count(tx: TenantTransaction, projectId: string): Promise<number> {
    const [row] = await tx
      .select({ active: count() })
      .from(workflowState)
      .where(and(eq(workflowState.projectId, projectId), inArray(workflowState.status, [...ACTIVE_WORKFLOW_STATUSES])));
    return row?.active ?? 0;
  },
};
