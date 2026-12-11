// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type Client } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { seedProject, seedReference, startResearchPostgres, type ResearchPostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';

export function evidenceTestDatabase() {
  const database = 'evidence_test';
  let postgres: ResearchPostgres;
  let appPool: Pool;
  let systemPool: Pool;
  beforeAll(async () => {
    postgres = await startResearchPostgres();
    await postgres.createDatabase(database);
    await runMigrations(postgres.migratorUrl(database));
    appPool = new Pool({ connectionString: postgres.url(database, 'app') });
    systemPool = new Pool({ connectionString: postgres.url(database, 'system') });
  }, 180_000);
  afterAll(async () => {
    await Promise.all([appPool?.end(), systemPool?.end()]);
    await postgres?.stop();
  });
  return {
    app: () => drizzle(appPool),
    system: () => drizzle(systemPool),
    asSystem: <T>(work: (client: Client) => Promise<T>) => postgres.asRole(database, 'system', undefined, work),
    rows: <Row extends Record<string, unknown>>(query: string, params: unknown[] = []) => postgres.admin<Row>(database, query, params),
    async tenant() {
      const accountId = randomUUID();
      return postgres.asRole(database, 'system', undefined, async (client) => {
        const projectId = await seedProject(client, accountId);
        const referenceId = await seedReference(client, accountId, projectId);
        return { accountId, projectId, referenceId };
      });
    },
  };
}
