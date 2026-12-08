// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Whose fault is a failed inbox transaction: the infrastructure, then the consumer waits and the delivery is not
// counted, or the message and its handler, then it counts towards the delivery limit. Decided by where it failed, not by
// a list of codes, which would miss some (read-only database, refused login, unknown host).

/** First and longest wait before a message is returned to the queue during an outage. */
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 10_000;

/** The steps of the inbox transaction; `failure` is what the handler threw. */
export type InboxStep = { at: 'inbox' } | { at: 'handler'; failure?: { error: unknown } } | { at: 'commit' };

/**
 * - `inbox` (connection, BEGIN, insert into app.inbox): the infrastructure, unless PostgreSQL refuses the values of the
 *   message (class 22 data, 23 constraint), which it would do at each delivery.
 * - `handler`: Drizzle then rolls back on the same connection. When that works the database is there, and the error
 *   thrown is the one of the handler, its own network errors (HTTP) and deadlocks (40P01) included. When it fails the
 *   connection is lost, and the error thrown is the one of the rollback. A handler idle longer than
 *   `idle_in_transaction_session_timeout` also loses its connection: it is then retried without a limit.
 * - `commit`: refused by the server (SQLSTATE: deferred constraint, 40001), the fault of the handler. Without an answer
 *   the connection is lost and the transaction may be committed: redelivered, the inbox drops it if it was.
 */
export function isInfrastructureOutage(error: unknown, step: InboxStep): boolean {
  if (step.at === 'handler') return !step.failure || step.failure.error !== error;
  const state = sqlState(error);
  return step.at === 'inbox' ? !/^2[23]/.test(state ?? '') : state === undefined;
}

/** SQLSTATE of an error sent by PostgreSQL (it has a severity, network errors do not), also when Drizzle wraps it. */
function sqlState(error: unknown): string | undefined {
  const { code, severity } = ((error instanceof Error && error.cause) || error || {}) as { code?: unknown; severity?: unknown };
  return typeof code === 'string' && typeof severity === 'string' ? code : undefined;
}

/** The wait of one consumer: as long as the outage has lasted, so it doubles at each round whatever the prefetch. */
export class OutageWait {
  private since?: number;

  next(now = Date.now()): number {
    this.since ??= now;
    return Math.min(LONGEST_WAIT_MS, Math.max(FIRST_WAIT_MS, now - this.since));
  }

  /** A message got through. */
  end(): void {
    this.since = undefined;
  }
}
