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

    const token = await stack.agentRunToken(scope, ['manuscript_file']);
    const send = (payload: unknown) =>
      stack.request(scope, '/context-bundle', { method: 'POST', payload, internal: true, token });
    expect(
      (
        await stack.request(scope, '/context-bundle', {
          method: 'POST',
          payload: {},
          internal: true,
          caller: 'planning',
        })
      ).status,
    ).toBe(403);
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

  it('từ chối đọc ngoài phạm vi Agent Run và ghi audit vào tài khoản của token (CTX-ISOLATION-001)', async () => {
    const project = await stack.project();
    await stack.init(project);
    const sameAccount = await stack.project(undefined, project.accountId);
    const otherAccount = await stack.project();
    const tokenWithoutRead = await stack.agentRunToken(project, ['evidence']);
    const tokenWithoutProject = await stack.agentRunToken({ accountId: project.accountId }, ['manuscript_file']);
    const tokenForOtherProject = await stack.agentRunToken(sameAccount, ['manuscript_file']);
    const tokenForOtherAccount = await stack.agentRunToken(
      { accountId: otherAccount.accountId, projectId: project.projectId },
      ['manuscript_file'],
    );

    for (const token of [
      tokenWithoutRead,
      tokenWithoutProject,
      tokenForOtherProject,
      tokenForOtherAccount,
      undefined,
    ]) {
      const response = await stack.request(project, '/context-bundle', {
        method: 'POST',
        payload: {},
        internal: true,
        caller: 'agent-core',
        token,
      });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: 'not_found' });
    }

    const audit = await stack.pg.admin(
      stack.database,
      `SELECT account_id, count(*)::int AS count FROM app.outbox
       WHERE kind = 'audit' AND payload->'data'->>'action' = 'manuscript.access_denied'
         AND payload->'data'->>'objectId' = $1
       GROUP BY account_id`,
      [project.projectId],
    );
    expect(audit).toHaveLength(2);
    expect(audit).toEqual(
      expect.arrayContaining([
        { account_id: project.accountId, count: 4 },
        { account_id: otherAccount.accountId, count: 1 },
      ]),
    );
  });
});
