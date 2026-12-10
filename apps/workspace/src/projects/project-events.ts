// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Sự kiện và Audit Event của project (PID-00044 EC16, EC17, EC22): ghi vào outbox trong giao dịch của lệnh, relay phát sau.
// `data` theo type sinh từ docs/api-design/events/asyncapi.yaml.

import type { ProjectLifecycleChangedMessage, ResearchContextVersionedMessage } from '@sires/contracts';
import { type AuditInput, emitAudit, type TenantTransaction, writeEvent } from '@sires/platform';
import { WORKSPACE_SERVICE } from '../auth/service-auth';
import type { Caller } from './caller';
import type { ContextVersionRow, ProjectRow } from './project-view';

export type ProjectChange = ProjectLifecycleChangedMessage['data']['change'];

/** Một lệnh ghi đang chạy: giao dịch, người gọi và thời điểm của nó. */
export interface Command {
  readonly tx: TenantTransaction;
  readonly caller: Caller;
  readonly now: Date;
}

/** project.lifecycle_changed; version của aggregate là row_version sau thay đổi. Routing key có thêm `change`. */
export async function publishLifecycleChanged({ tx, caller, now }: Command, project: ProjectRow, change: ProjectChange): Promise<void> {
  const data: ProjectLifecycleChangedMessage['data'] = {
    change,
    status: project.status,
    ...(change === 'deleted' && project.purgeAfter ? { purgeAfter: project.purgeAfter.toISOString() } : {}),
  };
  await writeEvent(tx, {
    producer: WORKSPACE_SERVICE,
    type: 'project.lifecycle_changed',
    accountId: caller.accountId,
    projectId: project.id,
    actor: caller.actor,
    aggregate: { type: 'research_project', id: project.id, version: project.rowVersion },
    data,
    occurredAt: now,
  });
}

/** research_context.versioned; v1 không có changedFields (H9). Bản ghi bất biến nên version của aggregate là 1. */
export async function publishContextVersioned(
  { tx, caller, now }: Command,
  version: ContextVersionRow,
  changedFields?: string[],
): Promise<void> {
  const data: ResearchContextVersionedMessage['data'] = {
    contextVersionId: version.id,
    versionNumber: version.versionNumber,
    ...(changedFields ? { changedFields } : {}),
  };
  await writeEvent(tx, {
    producer: WORKSPACE_SERVICE,
    type: 'research_context.versioned',
    accountId: caller.accountId,
    projectId: version.projectId,
    actor: caller.actor,
    aggregate: { type: 'research_context_version', id: version.id, version: 1 },
    data,
    occurredAt: now,
  });
}

/** Audit Event của một lệnh trên project; `accountLevel` (xóa, khôi phục) thì không gắn projectId (EC17). */
export async function auditProject(
  { tx, caller }: Command,
  project: ProjectRow,
  action: string,
  details: Pick<AuditInput, 'apr' | 'fromState' | 'toState' | 'summary'> & { accountLevel?: boolean } = {},
): Promise<void> {
  const { accountLevel = false, ...fields } = details;
  await emitAudit(tx, {
    producer: WORKSPACE_SERVICE,
    accountId: caller.accountId,
    ...(accountLevel ? {} : { projectId: project.id }),
    actor: caller.actor,
    action: `research_project.${action}`,
    objectType: 'research_project',
    objectId: project.id,
    objectVersion: project.rowVersion,
    ...fields,
  });
}

/** Audit Event của Research Context mới; objectVersion là số version. */
export async function auditContextVersion({ tx, caller }: Command, version: ContextVersionRow): Promise<void> {
  await emitAudit(tx, {
    producer: WORKSPACE_SERVICE,
    accountId: caller.accountId,
    projectId: version.projectId,
    actor: caller.actor,
    action: 'research_context_version.created',
    objectType: 'research_context_version',
    objectId: version.id,
    objectVersion: version.versionNumber,
  });
}
