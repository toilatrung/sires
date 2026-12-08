// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRevisionsTest } from './revisions.testkit';

describe('Manual submission revisions', () => {
  let stack: Awaited<ReturnType<typeof startRevisionsTest>>;
  beforeAll(async () => {
    stack = await startRevisionsTest();
  }, 180_000);
  afterAll(async () => stack?.stop(), 60_000);

  it('AC03 đúng một revision có taskId và actor, kiểm hash và caller (EC02, EC07, EC22, EC25–EC27)', async () => {
    const scope = await stack.project();
    const supplied = {
      taskId: randomUUID(),
      submittedBy: { type: 'researcher', accountId: scope.accountId },
      artifactVersionIds: [randomUUID()],
      files: [{ path: 'result.tex', content: 'text' }],
    };
    const key = randomUUID();
    const send = (payload: unknown, id = randomUUID(), caller: 'planning' | 'research' = 'planning') =>
      stack.request(scope, '/manual-submission-revisions', {
        method: 'POST',
        payload,
        key: id,
        caller,
        internal: true,
      });

    expect((await send(supplied)).status).toBe(409);
    const first = await stack.init(scope);
    expect((await send(supplied, randomUUID(), 'research')).status).toBe(403);
    expect(
      (await send({ ...supplied, files: [{ path: 'bibliography/references.bib', content: 'invalid' }] })).status,
    ).toBe(400);
    expect((await send({ ...supplied, files: [supplied.files[0], supplied.files[0]] })).status).toBe(400);
    expect((await send({ ...supplied, submittedBy: { type: 'system', component: 'planning' } })).status).toBe(400);
    expect((await send({ ...supplied, files: [{ path: 'empty.tex' }] })).status).toBe(400);
    expect((await send({ ...supplied, files: [{ ...supplied.files[0], fileUploadId: randomUUID() }] })).status).toBe(
      400,
    );

    const { items } = (await (await stack.request(scope, '/files')).json()) as { items: { contentHash: string }[] };
    const payload = {
      ...supplied,
      files: [{ path: 'main.tex', content: 'updated', beforeHash: items[0].contentHash }, supplied.files[0]],
    };
    const created = await send(payload, key);
    expect(created.status).toBe(201);
    const revision = (await created.json()) as { id: string; changes: unknown[] };
    expect(revision).toMatchObject({
      source: 'manual_submission',
      taskId: supplied.taskId,
      createdBy: supplied.submittedBy,
      parentRevisionId: first.currentRevisionId,
      artifactVersionIds: supplied.artifactVersionIds,
      revisionNumber: 2,
    });
    expect(revision.changes).toMatchObject([
      { path: 'main.tex', operation: 'modify', beforeHash: items[0].contentHash },
      { path: 'result.tex', operation: 'add' },
    ]);
    const retry = await send(payload, key);
    expect(await retry.json()).toEqual(revision);

    const mismatch = await send({ ...supplied, files: [{ path: 'third.tex', content: 'new' }, supplied.files[0]] });
    expect(mismatch.status).toBe(409);
    expect(await mismatch.json()).toMatchObject({ code: 'base_revision_mismatch' });
    expect(await (await stack.request(scope)).json()).toMatchObject({
      currentRevisionId: revision.id,
      currentRevisionNumber: 2,
    });
    const files = (await (await stack.request(scope, '/files')).json()) as { items: { path: string }[] };
    expect(files.items.map((item) => item.path)).toEqual(['main.tex', 'result.tex']);
  });

  it('nộp lô nhiều file: giới hạn áp cho từng file, không cho cả lô (H9, EC28)', async () => {
    const scope = await stack.project();
    const first = await stack.init(scope);
    // Testkit đặt MANUSCRIPT_MAX_FILE_BYTES = 1024; lô 11 file vượt 6 lần giới hạn một file.
    const send = (last: string) =>
      stack.request(scope, '/manual-submission-revisions', {
        method: 'POST',
        key: randomUUID(),
        caller: 'planning',
        internal: true,
        payload: {
          taskId: randomUUID(),
          submittedBy: { type: 'researcher', accountId: scope.accountId },
          files: Array.from({ length: 11 }, (_, index) => ({
            path: `results/part-${index}.tex`,
            content: index === 10 ? last : String(index).padEnd(1024, 'x'),
          })),
        },
      });
    const blobs = await stack.blobCount(scope.accountId);

    const refused = await send('y'.repeat(1025));
    expect(refused.status).toBe(413);
    expect(await refused.json()).toMatchObject({ code: 'payload_too_large' });
    expect(await (await stack.request(scope)).json()).toMatchObject({ currentRevisionId: first.currentRevisionId });
    expect(await stack.blobCount(scope.accountId)).toBe(blobs);

    const created = await send('y'.repeat(1024));
    expect(created.status).toBe(201);
    const revision = (await created.json()) as { source: string; revisionNumber: number; changes: unknown[] };
    expect(revision).toMatchObject({ source: 'manual_submission', revisionNumber: 2 });
    expect(revision.changes).toHaveLength(11);
  });
});
