// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { emitAudit, writeEvent, type ActorRef, type SqlExecutor } from '@sires/platform';
import type { claim, EvidenceStatus } from '../db/schema';

type EvidenceChange = { objectType: 'evidence'; fromState: EvidenceStatus; toState: EvidenceStatus };
type ClaimReview = { objectType: 'claim'; approvalStatus: (typeof claim.$inferSelect)['approvalStatus'] };

interface ObjectVersion {
  id: string;
  accountId: string;
  projectId: string;
  rowVersion: number;
  taskId: string | null;
}

export function writeResearchStatusEvent(
  tx: SqlExecutor,
  object: ObjectVersion,
  change: EvidenceChange | ClaimReview,
  actor: ActorRef,
) {
  const state = change.objectType === 'evidence'
    ? { fromState: change.fromState, toState: change.toState }
    : { fromState: change.approvalStatus, toState: change.approvalStatus, needsReview: true };

  return writeEvent(tx, {
    producer: 'research',
    type: 'research.object_status_changed',
    accountId: object.accountId,
    projectId: object.projectId,
    actor,
    aggregate: { type: change.objectType, id: object.id, version: object.rowVersion },
    data: { objectType: change.objectType, objectId: object.id, ...state, ...(object.taskId ? { taskId: object.taskId } : {}) },
  });
}

type AuditAction =
  | { action: 'evidence.excluded' | 'evidence.restored'; objectType: 'evidence'; fromState: EvidenceStatus; toState: EvidenceStatus }
  | { action: 'evidence.cross_account_denied'; objectType: 'reference' };

export function writeEvidenceAudit(
  tx: SqlExecutor,
  object: { id: string; accountId: string; projectId: string; rowVersion?: number },
  action: AuditAction,
  actor: ActorRef,
) {
  return emitAudit(tx, {
    producer: 'research',
    accountId: object.accountId,
    projectId: object.projectId,
    actor,
    objectId: object.id,
    ...(object.rowVersion === undefined ? {} : { objectVersion: object.rowVersion }),
    ...action,
  });
}
