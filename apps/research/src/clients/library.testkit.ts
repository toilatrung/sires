// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { vi } from 'vitest';
import { ResearchDependencyError } from './knowledge.client';
import type { LibraryClient } from './library.client';

export function libraryStub() {
  return {
    lookupReferences: vi.fn<LibraryClient['lookupReferences']>().mockRejectedValue(
      new ResearchDependencyError('library', 'lookupReferences'),
    ),
  } satisfies LibraryClient;
}
