// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  seedProject, seedReference, startResearchPostgres, SYSTEM_ACTOR, type ResearchPostgres,
} from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { evidence } from '../db/schema';
import { assertEvidenceTransition, isEvidenceLinkable } from './evidence.rules';

describe('evidence rules', () => {
  it('only active evidence is linkable', () => {
    expect(isEvidenceLinkable('Active')).toBe(true);
    expect(isEvidenceLinkable('Excluded')).toBe(false);
    expect(isEvidenceLinkable('Stale')).toBe(false);
  });

  it('rejects transitions outside PRD 18.2', () => {
    expect(() => assertEvidenceTransition('Active', 'Excluded')).not.toThrow();
    expect(() => assertEvidenceTransition('Excluded', 'Active')).not.toThrow();
    expect(() => assertEvidenceTransition('Active', 'Stale')).not.toThrow();
    expect(() => assertEvidenceTransition('Stale', 'Active')).toThrow();
    expect(() => assertEvidenceTransition('Excluded', 'Stale')).toThrow();
    expect(() => assertEvidenceTransition('Active', 'Active')).toThrow();
  });
});

describe('evidence schema', () => {
  let postgres: ResearchPostgres | undefined;
  const database = 'evidence_schema';
  const accountId = randomUUID();

  beforeAll(async () => {
    postgres = await startResearchPostgres();
    await postgres.createDatabase(database);
    await runMigrations(postgres.migratorUrl(database));
  }, 180_000);

  afterAll(async () => {
    await postgres?.stop();
  });

  it('drizzle schema matches migration', async () => {
    const pg = postgres!;
    const { projectId, referenceId } = await pg.asRole(database, 'system', undefined, async (client) => {
      const projectId = await seedProject(client, accountId);
      return { projectId, referenceId: await seedReference(client, accountId, projectId) };
    });
    await pg.asRole(database, 'app', accountId, async (client) => {
      const db = drizzle(client);
      const location = { page: 1, paragraph: 2, charStart: 17, charEnd: 21 };
      const [saved] = await db.insert(evidence).values({
        accountId,
        projectId,
        referenceId,
        chunkId: randomUUID(),
        quote: 'Test',
        location,
        createdBy: SYSTEM_ACTOR,
      }).returning({ id: evidence.id });
      const [read] = await db.select().from(evidence).where(eq(evidence.id, saved.id));
      expect(read).toMatchObject({ accountId, projectId, referenceId, location, status: 'Active', rowVersion: 1 });
    });
  });
});
