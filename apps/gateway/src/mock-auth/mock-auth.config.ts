// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

export const MOCK_AUTH_OPTIONS = Symbol('MOCK_AUTH_OPTIONS');
export const MOCK_AUTH_ROUTES = [
  { method: 'GET', path: '/auth/login', operationId: 'startLogin' },
  { method: 'GET', path: '/auth/callback', operationId: 'completeLogin' },
  { method: 'GET', path: '/auth/session', operationId: 'getSession' },
  { method: 'POST', path: '/auth/logout', operationId: 'logout' },
  { method: 'GET', path: '/me', operationId: 'getMe' },
] as const;

export interface MockAuthOptions {
  issuer: string;
  appOrigin: string;
  clientId: string;
  clientSecret: string;
  databaseUrl: string;
  now?: () => number;
}

/** Mock auth must be explicitly enabled; never runs in production or against external hosts. */
export function mockAuthOptions(env: NodeJS.ProcessEnv): MockAuthOptions | undefined {
  if (!env['SIRES_AUTH_MODE']) return undefined;
  if (env['SIRES_AUTH_MODE'] !== 'mock') throw new Error('SIRES_AUTH_MODE chưa được hỗ trợ.');
  if (env['NODE_ENV'] === 'production') throw new Error('Không được bật mock auth trong production.');
  const issuer = env['SIRES_MOCK_ISSUER'] ?? 'http://localhost:9400';
  const appOrigin = env['SIRES_MOCK_APP_ORIGIN'] ?? 'http://localhost:5173';
  const databaseUrl = env['SIRES_MOCK_DATABASE_URL'] ?? 'postgresql://sires:sires-local@127.0.0.1:5432/sires_gateway';
  let database: URL;
  try {
    database = new URL(databaseUrl);
  } catch {
    throw new Error('SIRES_MOCK_DATABASE_URL không hợp lệ.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    !['127.0.0.1', 'localhost'].includes(database.hostname)
  ) {
    throw new Error('DB mock phải là PostgreSQL local.');
  }
  for (const value of [issuer, appOrigin]) {
    const url = new URL(value);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol !== 'http:' || url.origin !== value) {
      throw new Error('Mock auth chỉ nhận HTTP origin localhost hoặc 127.0.0.1, không có path.');
    }
  }
  if (new URL(issuer).hostname !== new URL(appOrigin).hostname) {
    throw new Error('Mock issuer và app phải dùng cùng hostname để tránh lỗi cookie.');
  }
  return {
    issuer,
    appOrigin,
    databaseUrl,
    clientId: env['SIRES_MOCK_CLIENT_ID'] ?? 'sires-gateway-local',
    clientSecret: env['SIRES_MOCK_CLIENT_SECRET'] ?? 'sires-local-gateway-secret',
  };
}

/** Reject open redirects, backslashes, control characters and encoded variants. */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/dashboard';
  try {
    const decoded = decodeURIComponent(value);
    if (
      !decoded.startsWith('/') ||
      decoded.startsWith('//') ||
      decoded.includes('\\') ||
      [...decoded].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)
    )
      return '/dashboard';
    const url = new URL(value, 'http://sires.local');
    if (url.origin !== 'http://sires.local' || url.pathname === '/sign-in' || url.pathname.startsWith('/api/'))
      return '/dashboard';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/dashboard';
  }
}
