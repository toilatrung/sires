// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { Schemas } from './types';
import type { EventInput } from './events';

type Reference = Schemas['Reference'];
type ReferenceObserver = (reference: Reference, emit: (event: EventInput) => void) => void;

// The browser mock has one Research demo store. Test stores keep their own fixtures.
let observer: ReferenceObserver | undefined;

export function observeReferenceLifecycle(onChange: ReferenceObserver): void {
  observer = onChange;
}

export function publishReferenceLifecycle(reference: Reference, emit: (event: EventInput) => void): void {
  observer?.(reference, emit);
}
