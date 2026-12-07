// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { TenantTransaction } from '@sires/platform';
import { sql } from 'drizzle-orm';

// Match request writes and replica updates even when a replica row has yet to be inserted.
export async function lockProject(tx: TenantTransaction, projectId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${projectId.toLowerCase()}, 5201))`);
}

export async function lockReferences(tx: TenantTransaction, referenceIds: readonly string[]): Promise<void> {
  for (const referenceId of [...new Set(referenceIds.map((id) => id.toLowerCase()))].sort()) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${referenceId}, 5202))`);
  }
}
