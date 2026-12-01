// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Module } from '@nestjs/common';
import { createServiceApp } from '@sires/platform';
import { FakeOidcProvider, startPostgres, type StartedPostgres } from '@sires/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_AUTH_OPTIONS, MOCK_AUTH_ROUTES, mockAuthOptions, safeReturnTo } from './mock-auth.config';
import { MockAuthController } from './mock-auth.controller';
import { MockAuthService } from './mock-auth.service';
import { MockAuthModule } from './mock-auth.module';
import { MockAuthStore } from './mock-auth.store';

const origin = 'http://127.0.0.1:5173';
let provider: FakeOidcProvider;
let app: Awaited<ReturnType<typeof createServiceApp>>;
let now: number;
let postgres: StartedPostgres;
let database: Pool;
let createApp: () => ReturnType<typeof createServiceApp>;

beforeAll(async () => {
  postgres = await startPostgres({ extensions: [] });
  database = new Pool({ connectionString: postgres.connectionUri });
}, 180_000);
afterAll(async () => {
  await database?.end();
  await postgres?.stop();
});
const cookieFrom = (response: { headers: Record<string, unknown> }, name: string) => {
  const value = response.headers['set-cookie'];
  return (
    (Array.isArray(value) ? value : [value])
      .map(String)
      .find((cookie) => cookie.startsWith(`${name}=`))
      ?.split(';')[0] ?? ''
  );
};

beforeEach(async () => {
  now = Date.now();
  provider = await new FakeOidcProvider({
    clients: [
      {
        clientId: 'sires-local',
        clientSecret: 'sires-local-mock-only',
        redirectUris: [`${origin}/api/v1/auth/callback`],
      },
    ],
    now: () => now,
  }).start();
  @Module({
    controllers: [MockAuthController],
    providers: [
      MockAuthService,
      MockAuthStore,
      {
        provide: MOCK_AUTH_OPTIONS,
        useValue: {
          issuer: provider.issuer,
          appOrigin: origin,
          clientId: 'sires-local',
          clientSecret: 'sires-local-mock-only',
          databaseUrl: postgres.connectionUri,
          now: () => now,
        },
      },
    ],
  })
  class Harness {}
  createApp = () =>
    createServiceApp(
      Harness,
      { name: 'gateway', port: 3000, database: 'sires_gateway' },
      { logDestination: { write() {} } },
    );
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await database.query('TRUNCATE mock_auth.record');
});
afterEach(async () => {
  await app?.close();
  await provider?.close();
});

async function login(returnTo = '/dashboard') {
  const start = await app.inject({ method: 'GET', url: `/api/v1/auth/login?${new URLSearchParams({ returnTo })}` });
  expect(start.statusCode).toBe(302);
  const pendingCookie = cookieFrom(start, 'sires_login');
  const authorization = await fetch(String(start.headers.location), { redirect: 'manual' });
  const callback = new URL(authorization.headers.get('location') ?? '');
  const complete = await app.inject({
    method: 'GET',
    url: callback.pathname + callback.search,
    headers: { cookie: pendingCookie },
  });
  expect(complete.statusCode).toBe(302);
  return { complete, cookie: cookieFrom(complete, 'sires_session'), pendingCookie, callback };
}

describe('local mock sign-in through gateway', () => {
  it('persists account and session across gateway restart in PostgreSQL and encrypts token records', async () => {
    const signedIn = await login();
    const first = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: signedIn.cookie },
    });
    const stored = (await database.query(`SELECT kind,value FROM mock_auth.record ORDER BY kind`)).rows;
    expect(stored.map((row) => row.kind)).toEqual(['account', 'session']);
    expect(stored[0].value.id).toBe(first.json().accountId);
    expect(stored[1].value.encrypted).toBeTypeOf('string');
    expect(JSON.stringify(stored[1].value)).not.toMatch(/accessToken|idToken|refreshToken|csrfToken/);
    await app.close();
    app = await createApp();
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    const restored = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: signedIn.cookie },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().accountId).toBe(first.json().accountId);
    expect(restored.headers['x-sires-data-store']).toBe('postgresql');
  });
  it('keeps the Explorer registry aligned with registered routes and aliases', () => {
    const router = app.getHttpAdapter().getInstance();
    for (const route of MOCK_AUTH_ROUTES) {
      expect(router.hasRoute({ method: route.method, url: `/api/v1${route.path}` })).toBe(true);
      expect(router.hasRoute({ method: route.method, url: route.path })).toBe(true);
    }
  });

  it('creates a cookie session and reuses the account without exposing provider tokens', async () => {
    const first = await login('/settings/profile?tab=info');
    expect(first.complete.headers.location).toBe(`${origin}/settings/profile?tab=info`);
    expect(first.complete.headers['set-cookie']).toEqual(
      expect.arrayContaining([expect.stringContaining('HttpOnly; SameSite=Lax')]),
    );
    const session = await app.inject({ method: 'GET', url: '/api/v1/auth/session', headers: { cookie: first.cookie } });
    expect(session.statusCode).toBe(200);
    expect(session.headers['x-sires-api-source']).toBe('mock');
    expect(Object.keys(session.json()).sort()).toEqual(['accountId', 'csrfToken', 'expiresAt']);
    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: first.cookie } });
    expect(me.json().profile).toEqual({ displayName: 'Nguyễn Văn Thử', email: 'researcher@example.test' });
    expect(me.json().id).toBe(session.json().accountId);
    expect(me.body).not.toMatch(/accessToken|idToken|refreshToken|clientSecret/);
    const second = await login();
    const another = await app.inject({ method: 'GET', url: '/auth/session', headers: { cookie: second.cookie } });
    expect(another.json().accountId).toBe(session.json().accountId);
    expect(second.cookie).not.toBe(first.cookie);
  });

  it('rejects callback without its cookie, wrong state, replay, and external returnTo', async () => {
    const first = await login('//evil.example');
    expect(first.complete.headers.location).toBe(`${origin}/dashboard`);
    for (const cookie of ['', first.pendingCookie]) {
      const replay = await app.inject({
        method: 'GET',
        url: first.callback.pathname + first.callback.search,
        headers: { cookie },
      });
      expect(replay.headers.location).toBe(`${origin}/sign-in?error=login_failed`);
      expect(cookieFrom(replay, 'sires_session')).toBe('');
    }
    const start = await app.inject({ method: 'GET', url: '/auth/login' });
    const authorize = await fetch(String(start.headers.location), { redirect: 'manual' });
    const callback = new URL(authorize.headers.get('location') ?? '');
    callback.searchParams.set('state', 'forged');
    const response = await app.inject({
      method: 'GET',
      url: callback.pathname + callback.search,
      headers: { cookie: cookieFrom(start, 'sires_login') },
    });
    expect(response.headers.location).toContain('error=login_failed');
    expect(cookieFrom(response, 'sires_session')).toBe('');
  });

  it('requires same-origin and CSRF, invalidates logout, and survives provider outage on logout', async () => {
    const signedIn = await login();
    const session = await app.inject({ method: 'GET', url: '/auth/session', headers: { cookie: signedIn.cookie } });
    for (const headers of [
      { origin, 'x-csrf-token': 'wrong' },
      { origin: 'http://evil.example', 'x-csrf-token': session.json().csrfToken },
    ]) {
      const rejected = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        headers: { ...headers, cookie: signedIn.cookie },
      });
      expect(rejected.statusCode).toBe(403);
    }
    provider.setUnavailable();
    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: {
        cookie: signedIn.cookie,
        origin,
        'x-csrf-token': session.json().csrfToken,
      },
    });
    expect(logout.statusCode).toBe(204);
    expect(logout.headers['set-cookie']).toEqual(expect.arrayContaining([expect.stringContaining('Max-Age=0')]));
    expect(
      (await app.inject({ method: 'GET', url: '/auth/session', headers: { cookie: signedIn.cookie } })).statusCode,
    ).toBe(401);
  });

  it('refreshes concurrently once and expires after 12h without user activity', async () => {
    const signedIn = await login();
    now += 871_000;
    const responses = await Promise.all(
      [1, 2].map(() =>
        app.inject({ method: 'GET', url: '/api/v1/auth/session', headers: { cookie: signedIn.cookie } }),
      ),
    );
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    now += 12 * 60 * 60 * 1000 + 1;
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/auth/session', headers: { cookie: signedIn.cookie } }))
        .statusCode,
    ).toBe(401);
  });

  it('keeps an unexpired session during outage and reports unavailable on new login', async () => {
    const signedIn = await login();
    provider.setUnavailable();
    const start = await app.inject({ method: 'GET', url: '/api/v1/auth/login' });
    expect(start.headers.location).toContain('error=oidc_unavailable');
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/auth/session', headers: { cookie: signedIn.cookie } }))
        .statusCode,
    ).toBe(200);
  });

  it('does not renew idle expiry when reading profile in the background', async () => {
    const signedIn = await login();
    now += 11 * 60 * 60 * 1000;
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: signedIn.cookie } })).statusCode,
    ).toBe(200);
    now += 60 * 60 * 1000 + 1;
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: signedIn.cookie } })).statusCode,
    ).toBe(401);
  });

  it('expires pending logins and refuses refresh after the provider rejects it', async () => {
    const start = await app.inject({ method: 'GET', url: '/api/v1/auth/login' });
    now += 301_000;
    const callback = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/callback?code=x&state=x',
      headers: { cookie: cookieFrom(start, 'sires_login') },
    });
    expect(callback.headers.location).toContain('error=login_failed');
    // Restore the provider clock before a fresh login: openid-client validates iat/exp against real time.
    now = Date.now();
    const signedIn = await login();
    provider.setUnavailable();
    now += 901_000;
    const rejected = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: signedIn.cookie },
    });
    expect(rejected.statusCode).toBe(401);
    provider.setAvailable();
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/auth/session', headers: { cookie: signedIn.cookie } }))
        .statusCode,
    ).toBe(401);
  });
});

it('only registers mock routes when enabled, rejects production and unsafe origin configuration', () => {
  expect(MockAuthModule.forEnvironment({})).toBeUndefined();
  expect(() => mockAuthOptions({ SIRES_AUTH_MODE: 'mock', NODE_ENV: 'production' })).toThrow(/production/);
  expect(() => mockAuthOptions({ SIRES_AUTH_MODE: 'mock', SIRES_MOCK_ISSUER: 'https://external.example' })).toThrow();
  expect(() => mockAuthOptions({ SIRES_AUTH_MODE: 'mock', SIRES_MOCK_APP_ORIGIN: 'http://127.0.0.1:5173' })).toThrow(
    /hostname/,
  );
  for (const input of [
    'https://evil.example',
    '//evil.example',
    '/%2f%2fevil.example',
    '/\\evil.example',
    '/%0aevil',
    '/sign-in',
  ]) {
    expect(safeReturnTo(input)).toBe('/dashboard');
  }
});
