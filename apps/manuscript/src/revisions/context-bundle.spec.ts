// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRevisionsTest } from './revisions.testkit';

describe('Manuscript context bundle', () => {
  let stack: Awaited<ReturnType<typeof startRevisionsTest>>;
  beforeAll(async () => {
    stack = await startRevisionsTest();
  }, 180_000);
  afterAll(async () => stack?.stop(), 60_000);

  it('trả tham chiếu theo revision, chỉ key Trusted và không ghi dữ liệu (EC21–EC23)', async () => {
    const scope = await stack.project();
    const first = await stack.init(scope);
    const trustedId = randomUUID();
    const revokedId = randomUUID();
    await stack.pg.admin(
      stack.database,
      `INSERT INTO replica.reference_state (reference_id, account_id, approval_status, bibtex_key, source_version)
       VALUES ($1,$3,'Trusted','trusted',1),($2,$3,'Trusted','revoked',1)`,
      [trustedId, revokedId, scope.accountId],
    );
    for (const [id, key] of [
      [trustedId, 'trusted'],
      [revokedId, 'revoked'],
    ]) {
      await stack.pg.admin(
        stack.database,
        `INSERT INTO app.bibliography_entry
           (account_id, project_id, manuscript_id, bibtex_key, reference_id, bibtex, generated_from_metadata_version, created_by)
         VALUES ($1,$2,$3,$4,$5,'',1,$6)`,
        [scope.accountId, scope.projectId, first.id, key, id, { type: 'system', component: 'test' }],
      );
    }
    await stack.pg.admin(
      stack.database,
      "UPDATE replica.reference_state SET approval_status = 'Revoked' WHERE reference_id = $1",
      [revokedId],
    );

    const send = (payload: unknown, caller: 'agent-core' | 'planning' = 'agent-core') =>
      stack.request(scope, '/context-bundle', { method: 'POST', payload, internal: true, caller });
    expect((await send({}, 'planning')).status).toBe(403);
    expect((await send({ paths: ['../elsewhere.tex'] })).status).toBe(400);
    const initial = await send({});
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({
      revisionId: first.currentRevisionId,
      fileTree: ['main.tex'],
      bundle: { entries: [{ ref: { type: 'manuscript_file', version: 1 }, content: { path: 'main.tex', text: '' } }] },
      citationKeys: [{ key: 'trusted', referenceId: trustedId }],
    });
    expect(await (await send({ paths: ['missing.tex'] })).json()).toMatchObject({
      fileTree: ['main.tex'],
      bundle: { entries: [] },
    });
    expect(
      await stack.pg.admin(stack.database, 'SELECT count(*)::int AS count FROM app.outbox WHERE account_id = $1', [
        scope.accountId,
      ]),
    ).toEqual([{ count: 2 }]);
  });
});
