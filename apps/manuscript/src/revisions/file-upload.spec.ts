// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startRevisionsTest } from './revisions.testkit';

describe('getFileUploadInternal stub', () => {
  let stack: Awaited<ReturnType<typeof startRevisionsTest>>;
  const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const hash = createHash('sha256').update(binary).digest('hex');
  const valid = randomUUID();
  const mismatch = randomUUID();
  const oversized = randomUUID();
  const unavailable = randomUUID();
  const knownUploads = new Set<string>([valid, mismatch, oversized]);
  let endpoint: string;
  const stub = createServer((request, response) => {
    if (request.url === '/download') {
      if (request.headers.authorization) return response.writeHead(400).end();
      return response.end(binary);
    }
    const id = request.url?.split('/').at(-1);
    if (id === unavailable) return response.writeHead(503).end();
    if (!request.headers.authorization?.startsWith('Bearer ') || !id || !knownUploads.has(id)) {
      return response.writeHead(404).end();
    }
    response.setHeader('Content-Type', 'application/json');
    return response.end(
      JSON.stringify({
        fileUploadId: id,
        contentHash: id === mismatch ? 'a'.repeat(64) : hash,
        sizeBytes: id === oversized ? 2048 : binary.length,
        mediaType: 'image/png',
        downloadUrl: `${endpoint}/download`,
        downloadUrlExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
  });
  beforeAll(async () => {
    stack = await startRevisionsTest();
    await new Promise<void>((resolve) => {
      stub.listen(0, '127.0.0.1', resolve);
    });
    const address = stub.address();
    if (!address || typeof address === 'string') throw new Error('Missing stub port');
    endpoint = `http://127.0.0.1:${address.port}`;
    vi.stubEnv('RESEARCH_INTERNAL_URL', endpoint);
  }, 180_000);
  afterAll(async () => {
    if (stub.listening)
      await new Promise<void>((resolve, reject) => stub.close((error) => (error ? reject(error) : resolve())));
    await stack?.stop();
  }, 60_000);

  it('chép ảnh, kiểm giới hạn, hash sai và upload mất (EC28–EC30)', async () => {
    const scope = await stack.project();
    const first = await stack.init(scope);
    const commit = (fileUploadId: string) =>
      stack.request(scope, '/revisions', {
        method: 'POST',
        key: randomUUID(),
        payload: {
          baseRevisionId: first.currentRevisionId,
          changes: [{ path: 'test.png', operation: 'add', fileUploadId }],
        },
      });
    for (const [id, status] of [
      [oversized, 413],
      [randomUUID(), 400],
      [mismatch, 400],
      [unavailable, 503],
    ] as const) {
      expect((await commit(id)).status).toBe(status);
      expect(await (await stack.request(scope)).json()).toMatchObject({ currentRevisionId: first.currentRevisionId });
    }
    const created = await commit(valid);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ changes: [{ path: 'test.png', afterHash: hash }] });
    const files = (await (await stack.request(scope, '/files')).json()) as { items: { id: string; path: string }[] };
    const image = files.items.find((item) => item.path === 'test.png');
    if (!image) throw new Error('Revision is missing test.png');
    const content = await stack.request(scope, `/files/${image.id}/content`);
    expect(content.headers.get('content-type')).toBe('application/octet-stream');
    expect(Buffer.from(await content.arrayBuffer())).toEqual(binary);

    const manual = await stack.request(scope, '/manual-submission-revisions', {
      method: 'POST',
      internal: true,
      caller: 'planning',
      key: randomUUID(),
      payload: {
        taskId: randomUUID(),
        submittedBy: { type: 'researcher', accountId: scope.accountId },
        files: [{ path: 'submitted.png', fileUploadId: valid }],
      },
    });
    expect(manual.status).toBe(201);
    expect(await manual.json()).toMatchObject({
      source: 'manual_submission',
      changes: [{ path: 'submitted.png', afterHash: hash }],
    });
  });
});
