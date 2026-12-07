// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { vi } from 'vitest';
import { ResearchDependencyError, type KnowledgeClient } from './knowledge.client';

export function knowledgeStub() {
  return {
    retrieveEvidence: vi.fn<KnowledgeClient['retrieveEvidence']>().mockRejectedValue(
      new ResearchDependencyError('knowledge', 'retrieveEvidence'),
    ),
    getChunks: vi.fn<KnowledgeClient['getChunks']>().mockRejectedValue(new ResearchDependencyError('knowledge', 'getChunks')),
    verifyQuotes: vi.fn<KnowledgeClient['verifyQuotes']>().mockRejectedValue(
      new ResearchDependencyError('knowledge', 'verifyQuotes'),
    ),
  } satisfies KnowledgeClient;
}
