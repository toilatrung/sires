// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRevisionsTest } from './revisions.testkit';

describe('Manuscript revisions', () => {
  let stack: Awaited<ReturnType<typeof startRevisionsTest>>;
  beforeAll(async () => {
    stack = await startRevisionsTest();
  }, 180_000);
  afterAll(async () => stack?.stop(), 60_000);

  it('AC01 Default và Blank, khởi tạo lặp, ETag và outbox trong giao dịch (EC01, EC02, EC14, EC31)', async () => {
    const scope = await stack.project();
    const key = randomUUID();
    const first = await stack.init(scope, 'Default', key);
    expect(await stack.init(scope, 'Default', key)).toEqual(first);
    expect(await (await stack.request(scope)).json()).toMatchObject({
      mainFile: 'main.tex',
      compiler: 'pdflatex',
      bibliographyTool: { engine: 'bibtex', package: 'natbib', style: 'plainnat' },
    });
    expect(await (await stack.request(scope, `/revisions/${first.currentRevisionId}`)).json()).toMatchObject({
      source: 'init',
      revisionNumber: 1,
      createdBy: { type: 'researcher', accountId: scope.accountId },
    });
    const [storedRevision] = await stack.pg.admin<{ tree: Record<string, string> }>(
      stack.database,
      'SELECT tree FROM app.manuscript_revision WHERE id = $1',
      [first.currentRevisionId],
    );
    expect(Object.keys(storedRevision.tree)).toHaveLength(8);
    const files = await stack.request(scope, '/files');
    const listed = (await files.json()) as { items: { path: string }[] };
    expect(listed.items.map((item) => item.path)).toEqual([
      'bibliography/references.bib',
      'figures/.gitkeep',
      'main.tex',
      'sections/conclusion.tex',
      'sections/introduction.tex',
      'sections/method.tex',
      'sections/related-work.tex',
      'sections/results.tex',
    ]);
    expect((await stack.request(scope)).headers.get('etag')).toBe('"1"');
    const duplicate = await stack.request(scope, '', {
      method: 'POST',
      key: randomUUID(),
      payload: { initMode: 'Blank' },
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: 'action_not_allowed_in_state' });
    const outbox = await stack.pg.admin(
      stack.database,
      'SELECT kind FROM app.outbox WHERE account_id = $1 ORDER BY kind',
      [scope.accountId],
    );
    expect(outbox).toEqual([{ kind: 'audit' }, { kind: 'event' }]);
    const blank = await stack.project();
    const empty = await stack.init(blank);
    expect(await (await stack.request(blank, '/files')).json()).toMatchObject({
      revisionId: empty.currentRevisionId,
      items: [{ path: 'main.tex', sizeBytes: 0 }],
    });
  });

  it('AC02 chỉ một commit thắng, giữ message và lịch sử qua đổi tên, khôi phục (EC08, EC09, EC11–EC17)', async () => {
    const scope = await stack.project();
    const first = await stack.init(scope);
    const request = (baseRevisionId: string, changes: unknown[], message?: string) =>
      stack.request(scope, '/revisions', {
        method: 'POST',
        key: randomUUID(),
        payload: { baseRevisionId, changes, message },
      });
    const [one, other] = await Promise.all([
      request(first.currentRevisionId, [{ path: 'main.tex', operation: 'modify', content: 'one' }], 'Saved'),
      request(first.currentRevisionId, [{ path: 'main.tex', operation: 'modify', content: 'two' }], 'Saved'),
    ]);
    expect([one.status, other.status].sort()).toEqual([201, 409]);
    const winner = (await (one.ok ? one : other).json()) as { id: string };
    expect(winner).toMatchObject({ revisionNumber: 2, message: 'Saved', parentRevisionId: first.currentRevisionId });
    expect(await (one.ok ? other : one).json()).toMatchObject({ code: 'base_revision_mismatch' });
    const oldFiles = (await (await stack.request(scope, `/files?revisionId=${winner.id}`)).json()) as {
      items: { id: string }[];
    };
    const oldId = oldFiles.items[0].id;
    const rename = await request(winner.id, [{ path: 'main.tex', operation: 'rename', newPath: 'paper.tex' }]);
    expect(rename.status).toBe(201);
    const renamed = (await rename.json()) as { id: string };
    expect((await stack.request(scope, `/files/${oldId}/content`)).status).toBe(404);
    const old = await stack.request(scope, `/files/${oldId}/content?revisionId=${winner.id}`);
    expect(old.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await old.text()).toBe(one.ok ? 'one' : 'two');
    const restore = await request(renamed.id, [
      { path: 'main.tex', operation: 'add', restoreFromRevisionId: winner.id },
    ]);
    expect(restore.status).toBe(201);
    expect(await restore.json()).toMatchObject({ revisionNumber: 4, source: 'direct_edit' });
    expect((await stack.request({ ...scope, accountId: randomUUID() })).status).toBe(404);

    type Page = { items: { revisionNumber: number }[]; nextCursor?: string };
    const page = (await (await stack.request(scope, '/revisions?limit=2')).json()) as Page;
    expect(page.items.map((item: { revisionNumber: number }) => item.revisionNumber)).toEqual([4, 3]);
    const next = (await (await stack.request(scope, `/revisions?limit=2&cursor=${page.nextCursor}`)).json()) as Page;
    expect(next.items.map((item: { revisionNumber: number }) => item.revisionNumber)).toEqual([2, 1]);
  });

  it('kiểm vòng đời project, dữ liệu đầu vào và cấu hình build (EC03–EC07, EC10, EC18–EC20, EC28)', async () => {
    const archived = await stack.project('Archived');
    const missing = await stack.project('none');
    const create = (scope: typeof archived) =>
      stack.request(scope, '', {
        method: 'POST',
        key: randomUUID(),
        payload: { initMode: 'Blank' },
      });
    expect((await create(archived)).status).toBe(409);
    expect((await create(missing)).status).toBe(404);
    expect((await create(await stack.project('Deleted'))).status).toBe(404);
    const scope = await stack.project();
    const first = await stack.init(scope);
    const commit = (changes: unknown[]) =>
      stack.request(scope, '/revisions', {
        method: 'POST',
        key: randomUUID(),
        payload: { baseRevisionId: first.currentRevisionId, changes },
      });
    for (const changes of [
      [{ path: '../secret.tex', operation: 'add', content: '' }],
      [{ path: 'bibliography/references.bib', operation: 'add', content: '' }],
      [{ path: 'main.tex', operation: 'modify' }],
      [{ path: 'main.tex', operation: 'add', content: '' }],
    ])
      expect((await commit(changes)).status).toBe(400);
    expect((await commit([{ path: 'main.tex', operation: 'modify', content: 'x'.repeat(1025) }])).status).toBe(413);
    const patch = (payload: unknown, ifMatch?: string) =>
      stack.request(scope, '', { method: 'PATCH', payload, ifMatch });
    expect((await patch({ compiler: 'xelatex' })).status).toBe(428);
    expect((await patch({ compiler: 'xelatex' }, '"7"')).status).toBe(412);
    expect((await patch({ compiler: 'lualatex' }, '"1"')).status).toBe(400);
    expect((await patch({ mainFile: 'absent.tex' }, '"1"')).status).toBe(400);
    const update = await patch({ compiler: 'xelatex' }, '"1"');
    expect(update.status).toBe(200);
    expect(update.headers.get('etag')).toBe('"2"');
    expect((await commit([{ path: 'main.tex', operation: 'delete' }])).status).toBe(201);
    expect((await patch({ compiler: 'pdflatex' }, '"2"')).status).toBe(412);
    expect(await (await stack.request(scope)).json()).toMatchObject({
      mainFile: 'main.tex',
      compiler: 'xelatex',
      rowVersion: 3,
    });
    expect((await patch({ compiler: 'pdflatex' }, '"3"')).status).toBe(200);
    await stack.pg.admin(stack.database, "UPDATE replica.project_state SET status = 'Archived' WHERE project_id = $1", [
      scope.projectId,
    ]);
    expect((await patch({ compiler: 'xelatex' }, '"4"')).status).toBe(409);
    expect((await stack.request(scope)).status).toBe(200);
  });

  it('commit quá cỡ trong lô nhiều file: giới hạn áp cho từng file, không cho cả lô (H9, EC28)', async () => {
    const scope = await stack.project();
    const first = await stack.init(scope);
    // Testkit đặt MANUSCRIPT_MAX_FILE_BYTES = 1024; lô 11 file vượt 6 lần giới hạn một file.
    const batch = (last: string) =>
      Array.from({ length: 11 }, (_, index) => ({
        path: `sections/part-${index}.tex`,
        operation: 'add',
        content: index === 10 ? last : String(index).padEnd(1024, 'x'),
      }));
    const commit = (changes: unknown[]) =>
      stack.request(scope, '/revisions', {
        method: 'POST',
        key: randomUUID(),
        payload: { baseRevisionId: first.currentRevisionId, changes },
      });
    const blobs = await stack.blobCount(scope.accountId);

    const refused = await commit(batch('y'.repeat(1025)));
    expect(refused.status).toBe(413);
    expect(await refused.json()).toMatchObject({ code: 'payload_too_large' });
    expect(await (await stack.request(scope)).json()).toMatchObject({ currentRevisionId: first.currentRevisionId });
    expect(await stack.blobCount(scope.accountId)).toBe(blobs);

    const created = await commit(batch('y'.repeat(1024)));
    expect(created.status).toBe(201);
    const revision = (await created.json()) as { revisionNumber: number; parentRevisionId: string; changes: unknown[] };
    expect(revision).toMatchObject({ revisionNumber: 2, parentRevisionId: first.currentRevisionId });
    expect(revision.changes).toHaveLength(11);
    const listed = (await (await stack.request(scope, '/files')).json()) as {
      items: { path: string; sizeBytes: number }[];
    };
    expect(listed.items.filter((item) => item.path.startsWith('sections/')).map((item) => item.sizeBytes)).toEqual(
      Array(11).fill(1024),
    );
  });

  it('MS-REVISION-001-AC01 khôi phục toàn bộ từ revision 3 và giữ các revision mới hơn', async () => {
    const scope = await stack.project();
    const initialized = await stack.init(scope);
    const commit = (baseRevisionId: string, changes: unknown[], key: string = randomUUID()) =>
      stack.request(scope, '/revisions', { method: 'POST', key, payload: { baseRevisionId, changes } });
    const edit = (content: string) => ({ path: 'main.tex', operation: 'modify', content });
    const key = randomUUID();
    const changed = await commit(initialized.currentRevisionId, [edit('two')], key);
    expect(changed.status).toBe(201);
    const second = (await changed.json()) as { id: string };
    expect(await (await commit(initialized.currentRevisionId, [edit('two')], key)).json()).toEqual(second);
    expect((await commit(initialized.currentRevisionId, [edit('other')], key)).status).toBe(422);

    const third = (await (await commit(second.id, [edit('three')])).json()) as {
      id: string;
      changes: { afterHash: string }[];
    };
    const fourth = (await (
      await commit(third.id, [edit('four'), { path: 'extra.tex', operation: 'add', content: 'extra' }])
    ).json()) as { id: string };
    const restored = await commit(fourth.id, [
      { path: 'main.tex', operation: 'modify', restoreFromRevisionId: third.id },
      { path: 'extra.tex', operation: 'delete' },
    ]);
    expect(restored.status).toBe(201);
    expect(await restored.json()).toMatchObject({
      revisionNumber: 5,
      parentRevisionId: fourth.id,
      source: 'direct_edit',
      createdBy: { type: 'researcher', accountId: scope.accountId },
      changes: [
        { path: 'main.tex', afterHash: third.changes[0].afterHash },
        { path: 'extra.tex', operation: 'delete' },
      ],
    });
    const historical = (await (await stack.request(scope, `/files?revisionId=${fourth.id}`)).json()) as {
      items: { path: string; id: string }[];
    };
    const current = (await (await stack.request(scope, '/files')).json()) as { items: { path: string; id: string }[] };
    expect(historical.items.map((file) => file.path)).toEqual(['extra.tex', 'main.tex']);
    expect(current.items.map((file) => file.path)).toEqual(['main.tex']);
    expect(await (await stack.request(scope, `/files/${current.items[0].id}/content`)).text()).toBe('three');
    expect(
      await (await stack.request(scope, `/files/${current.items[0].id}/content?revisionId=${fourth.id}`)).text(),
    ).toBe('four');
  });

  it('rollback của outbox không để lại revision hay audit (EC31)', async () => {
    const scope = await stack.project();
    const existing = await stack.init(scope);
    const another = await stack.project();
    await stack.pg.admin(
      stack.database,
      `
      CREATE FUNCTION app.test_reject_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'integration rollback check';
      END $$;
      CREATE TRIGGER test_reject_event BEFORE INSERT ON app.outbox
        FOR EACH ROW WHEN (NEW.kind = 'event') EXECUTE FUNCTION app.test_reject_event();
    `,
    );
    try {
      const init = await stack.request(another, '', {
        method: 'POST',
        key: randomUUID(),
        payload: { initMode: 'Blank' },
      });
      expect(init.status).toBe(500);
      const commit = await stack.request(scope, '/revisions', {
        method: 'POST',
        key: randomUUID(),
        payload: {
          baseRevisionId: existing.currentRevisionId,
          changes: [{ path: 'main.tex', operation: 'modify', content: 'rolled back' }],
        },
      });
      expect(commit.status).toBe(500);
      expect((await stack.request(another)).status).toBe(404);
      expect(await (await stack.request(scope)).json()).toMatchObject({
        currentRevisionId: existing.currentRevisionId,
      });
      expect(
        await stack.pg.admin(
          stack.database,
          'SELECT count(*)::int AS total FROM app.outbox WHERE account_id IN ($1, $2)',
          [scope.accountId, another.accountId],
        ),
      ).toEqual([{ total: 2 }]);
    } finally {
      await stack.pg.admin(
        stack.database,
        'DROP TRIGGER test_reject_event ON app.outbox; DROP FUNCTION app.test_reject_event()',
      );
    }
  });
});
