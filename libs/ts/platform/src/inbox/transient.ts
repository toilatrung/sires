// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Whose fault is a failed inbox transaction: the infrastructure or a conflict between transactions, then the consumer
// waits and the delivery is not counted, or the message and its handler, then it counts towards the delivery limit. An
// outage is decided by where it failed, not by a list of codes, which would miss some (read-only database, refused
// login, unknown host); a conflict by the two codes PostgreSQL has for it.

/** First and longest wait before a message is returned to the queue after a transient error. */
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 10_000;

/** PostgreSQL cancelled a valid transaction because of another one: serialization failure, deadlock. Running it again is the remedy. */
const CONFLICTS: readonly (string | undefined)[] = ['40001', '40P01'];

/**
 * This trigger of docs/database/ddl/00-common.sql also raises 40001, when the handler writes a row_version other than the
 * old one + 1: an error of the handler, the same at each delivery. Only the context of the error tells them apart; it has
 * no schema when `app` is in the search_path.
 */
const ROW_VERSION_TRIGGER = 'tg_row_version()';

/** The steps of the inbox transaction; `failure` is what the handler threw. */
export type InboxStep = { at: 'inbox' } | { at: 'handler'; failure?: { error: unknown } } | { at: 'commit' };

/**
 * True when the delivery must wait and not be counted. A conflict (40001, 40P01) is, at any step: a handler that throws
 * an error of its own keeps the one of the database as `cause`, or its `code`, `severity` and `where`. Otherwise:
 * - `inbox` (connection, BEGIN, insert into app.inbox): the infrastructure, unless PostgreSQL refuses the values of the
 *   message (class 22 data, 23 constraint), which it would do at each delivery.
 * - `handler`: Drizzle then rolls back on the same connection. When that works the database is there, and the error
 *   thrown is the one of the handler, its own network errors (HTTP) included. When it fails the
 *   connection is lost, and the error thrown is the one of the rollback. A handler idle longer than
 *   `idle_in_transaction_session_timeout` also loses its connection: it is then retried without a limit.
 * - `commit`: refused by the server (SQLSTATE: deferred constraint), the fault of the handler. Without an answer
 *   the connection is lost and the transaction may be committed: redelivered, the inbox drops it if it was.
 */
export function isTransient(error: unknown, step: InboxStep): boolean {
  const { code: state, where } = serverError(error);
  if (CONFLICTS.includes(state) && !where?.includes(ROW_VERSION_TRIGGER)) return true;
  if (step.at === 'handler') return !step.failure || step.failure.error !== error;
  return step.at === 'inbox' ? !/^2[23]/.test(state ?? '') : state === undefined;
}

/** SQLSTATE and context of an error sent by PostgreSQL (it has a severity, network errors do not), also when Drizzle and the handler wrap it. */
function serverError(error: unknown): { code?: string; where?: string } {
  // Bounded: a chain of causes may be a loop.
  for (let current = error, depth = 0; current && depth < 10; depth += 1) {
    const { code, severity, where, cause } = current as { code?: unknown; severity?: unknown; where?: unknown; cause?: unknown };
    if (typeof code === 'string' && typeof severity === 'string') return { code, where: typeof where === 'string' ? where : undefined };
    current = cause;
  }
  return {};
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
