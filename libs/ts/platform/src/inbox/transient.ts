// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Which errors of a handler are an outage of the infrastructure, and how long to wait for it. An error not listed here
// is an error of the handler: it counts towards the delivery limit, so no message is retried forever by mistake.

/** First and longest wait before a message is returned to the queue during an outage. */
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 10_000;

/** Network errors of Node. */
const NETWORK_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);

/**
 * SQLSTATE of a server that stops, starts or has no connection left; class 08 (connection) is tested apart. Not here,
 * though a retry may help: 40001, which app.tg_row_version also raises for a wrong row_version, the same at each
 * delivery, and 40P01, where a handler that always deadlocks must end in the dead-letter. Both are redelivered at once.
 */
const SERVER_CODES = new Set(['57P01', '57P02', '57P03', '53300']);

/** Errors of pg and pg-pool for a lost or unavailable connection: they have no code. */
const PG_MESSAGES = new Set([
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'Client has encountered a connection error and is not queryable',
  'timeout exceeded when trying to connect',
]);

/** True when the error, or one it wraps in `cause` (Drizzle wraps those of pg), is an outage of the infrastructure. */
export function isInfrastructureOutage(error: unknown): boolean {
  let current = error;
  // Bounded: a chain of causes may be a cycle.
  for (let depth = 0; depth < 10 && current instanceof Error; depth += 1) {
    const { code, severity } = current as { code?: unknown; severity?: unknown };
    if (typeof code === 'string') {
      if (NETWORK_CODES.has(code) || SERVER_CODES.has(code)) return true;
      // 08P01 is also a query with the wrong number of parameters (ERROR); only FATAL closes the connection.
      if (/^08[0-9A-Z]{3}$/.test(code) && (code !== '08P01' || severity === 'FATAL')) return true;
    }
    if (PG_MESSAGES.has(current.message)) return true;
    current = current.cause;
  }
  return false;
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
