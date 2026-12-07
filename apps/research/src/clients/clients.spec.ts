// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { ServiceTokenClient } from '@sires/platform';
import { describe, expect, it, vi } from 'vitest';
import { HttpKnowledgeClient } from './knowledge.client';
import { knowledgeStub } from './knowledge.testkit';
import { HttpLibraryClient } from './library.client';
import { libraryStub } from './library.testkit';

describe('research dependency clients', () => {
  it('sends service token and maps errors', async () => {
    const fetch = vi.fn<ServiceTokenClient['fetch']>().mockResolvedValueOnce(Response.json({ items: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const client = new HttpKnowledgeClient({ fetch }, 'http://knowledge.test', 500);
    await expect(client.getChunks({ chunkIds: [] })).resolves.toEqual({ items: [] });
    expect(fetch).toHaveBeenCalledWith('knowledge', new URL('http://knowledge.test/internal/chunks/get'), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"chunkIds":[]}', signal: expect.any(AbortSignal),
    }, { component: 'research-evidence' });
    const library = new HttpLibraryClient({ fetch }, 'http://library.test', 500);
    await expect(library.lookupReferences({ referenceIds: [] })).rejects.toMatchObject({ service: 'library', status: 403 });
  });

  it('stub implements client interface', async () => {
    const knowledge = knowledgeStub();
    knowledge.retrieveEvidence.mockResolvedValue({ retrievalConfigVersion: 'rc-1', candidates: [] });
    await expect(knowledge.retrieveEvidence({ query: 'evidence' })).resolves.toMatchObject({ candidates: [] });
    await expect(libraryStub().lookupReferences({ referenceIds: [] })).rejects.toMatchObject({ operation: 'lookupReferences' });
  });
});
