// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { assertTransition } from '@sires/platform';
import type { EvidenceStatus } from '../db/schema';
import { evidenceMachine } from '../domain/state-machines';

export function assertEvidenceTransition(from: EvidenceStatus, to: EvidenceStatus): void {
  assertTransition(evidenceMachine, from, to);
}

export function isEvidenceLinkable(status: EvidenceStatus): boolean {
  return status === 'Active';
}
