// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

export const APP_DB = Symbol('research.appDb');
export const SYSTEM_DB = Symbol('research.systemDb');
const POOLS = Symbol('research.dbPools');

function connect(role: 'APP' | 'SYSTEM') {
  const name = `DATABASE_${role}_URL`;
  const connectionString = process.env[name];
  if (!connectionString) throw new Error(`Missing ${name}`);
  return new Pool({ connectionString, application_name: `research-${role.toLowerCase()}` });
}

type Pools = { app: Pool; system: Pool };

@Global()
@Module({
  providers: [
    { provide: POOLS, useFactory: (): Pools => ({ app: connect('APP'), system: connect('SYSTEM') }) },
    { provide: APP_DB, inject: [POOLS], useFactory: (pools: Pools) => drizzle(pools.app) },
    { provide: SYSTEM_DB, inject: [POOLS], useFactory: (pools: Pools) => drizzle(pools.system) },
  ],
  exports: [APP_DB, SYSTEM_DB],
})
export class ResearchDatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(POOLS) private readonly pools: Pools) {}

  async onApplicationShutdown() {
    await Promise.allSettled([this.pools.app.end(), this.pools.system.end()]);
  }
}
