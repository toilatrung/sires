// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { describe, expect, it } from 'vitest';
import { seedProject, SYSTEM_ACTOR } from '../db/database.testkit';
import { evidenceTestDatabase } from '../evidence/evidence.testkit';
import { searchResearch } from './search.module';

describe('research search', () => {
  const db = evidenceTestDatabase();

  it('account and project scope, archived visible and deleted hidden', async () => {
    const owned = await db.tenant();
    const foreign = await db.tenant();
    const sameAccount = { accountId: owned.accountId, projectId: await db.asSystem((client) => seedProject(client, owned.accountId)) };
    for (const tenant of [owned, sameAccount, foreign]) {
      await db.rows("INSERT INTO app.artifact (account_id, project_id, type, title, created_by) VALUES ($1, $2, 'note', 'A rare needle', $3)",
        [tenant.accountId, tenant.projectId, SYSTEM_ACTOR]);
    }
    await db.rows("UPDATE replica.project_state SET status = 'Archived' WHERE project_id = $1", [owned.projectId]);
    expect((await searchResearch(db.app(), owned.accountId, 'needle', undefined, 50)).items.map(({ projectId }) => projectId).sort())
      .toEqual([owned.projectId, sameAccount.projectId].sort());
    expect((await searchResearch(db.app(), owned.accountId, 'needle', owned.projectId, 50)).items)
      .toEqual([expect.objectContaining({ objectType: 'artifact', projectId: owned.projectId, title: 'A rare needle' })]);
    expect((await searchResearch(db.app(), owned.accountId, 'needle', foreign.projectId, 50)).items).toEqual([]);
    await db.rows('UPDATE replica.project_state SET deleted_at = now() WHERE project_id = $1', [owned.projectId]);
    expect((await searchResearch(db.app(), owned.accountId, 'needle', owned.projectId, 50)).items).toEqual([]);
  });

  it('special characters are plain text', async () => {
    const { accountId } = await db.tenant();
    await expect(searchResearch(db.app(), accountId, "'&|:<>()", undefined, 50)).resolves.toEqual({ items: [] });
  });
});
