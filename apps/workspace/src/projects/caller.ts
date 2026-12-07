// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Người gọi của một request đã qua guard token nội bộ. API công khai của project chỉ nhận Researcher do gateway ký
// (PID-00044 EC11, H5; ServiceTokenClaims): token agent hay system bị từ chối trước khi chạm database.

import { type ActorRef, ProblemException, type ServiceAuthContext } from '@sires/platform';

export interface Caller {
  readonly accountId: string;
  /** Ghi vào created_by, updated_by, confirmed_by, sự kiện và Audit Event. */
  readonly actor: ActorRef;
}

/** Researcher của token do gateway ký; token khác → 403 caller_not_allowed. */
export function researcherCaller(auth: ServiceAuthContext): Caller {
  const { accountId, actor, signer } = auth;
  if (signer !== 'gateway' || actor.type !== 'researcher' || !accountId || (actor.accountId ?? accountId) !== accountId) {
    throw new ProblemException('caller_not_allowed');
  }
  return { accountId, actor: { type: 'researcher', accountId } };
}
