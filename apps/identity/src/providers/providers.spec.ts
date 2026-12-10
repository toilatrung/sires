// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  createServiceApp, issueServiceToken, localServiceSigner, withAccountTransaction,
} from '@sires/platform';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module';
import { startIdentityPostgres, type IdentityPostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { ProviderSecretService } from '../envelope';
import { manifest } from '../manifest';

const LIVE = process.env['PID48_S03_SMOKE'] === '1';
const PROVIDER_KEY = process.env['PID48_S03_PROVIDER_KEY'];
const PROVIDER_NAME = process.env['PID48_S03_PROVIDER_NAME'];
const PROVIDER_URL = process.env['PID48_S03_PROVIDER_URL'];
const LIVE_PROVIDER = LIVE && Boolean(PROVIDER_KEY && PROVIDER_URL && PROVIDER_NAME);
const DB = 'sires_provider_smoke';
const KEY_PAIRS = {
  identity: generateKeyPairSync('ec', { namedCurve: 'prime256v1' }),
  'agent-core': generateKeyPairSync('ec', { namedCurve: 'prime256v1' }),
  gateway: generateKeyPairSync('ec', { namedCurve: 'prime256v1' }),
  knowledge: generateKeyPairSync('ec', { namedCurve: 'prime256v1' }),
};
const keys = JSON.stringify({ keys: Object.entries(KEY_PAIRS).map(([kid, pair]) => ({
  ...pair.publicKey.export({ format: 'jwk' }), kid,
})) });

async function auth(service: keyof typeof KEY_PAIRS, accountId: string) {
  const actor = service === 'gateway'
    ? { type: 'researcher' as const, accountId }
    : { type: 'system' as const, component: 's03-test' };
  return { authorization: `Bearer ${await issueServiceToken(
    localServiceSigner(service, KEY_PAIRS[service].privateKey), { audience: 'identity', actor, accountId },
  )}` };
}

async function startAgentCore(identityUrl: string): Promise<{ url: string; process: ChildProcess }> {
  const root = resolve(__dirname, '../../../..');
  const python = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
  const child = spawn(resolve(root, python), ['apps/agent-core/tests/s03_provider_stub.py'], {
    cwd: root,
    env: {
      ...process.env,
      IDENTITY_INTERNAL_URL: identityUrl,
      SERVICE_TOKEN_SIGNING_KEY_PEM: KEY_PAIRS['agent-core'].privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
      SERVICE_TOKEN_SIGNING_KMS_KEY_ID: '',
      SERVICE_TOKEN_PUBLIC_KEYS: keys,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    const port = await new Promise<string>((resolvePort, reject) => {
      const timer = setTimeout(() => reject(new Error('Agent-core smoke startup timed out')), 20_000);
      let output = '';
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Agent-core smoke exited (${code})`)); });
      child.stdout?.on('data', (chunk: Buffer) => {
        output += chunk.toString();
        const match = /AGENT_CORE_SMOKE_PORT=(\d+)/.exec(output);
        if (match?.[1]) { clearTimeout(timer); resolvePort(match[1]); }
      });
    });
    const url = `http://127.0.0.1:${port}`;
    const readiness = AbortSignal.timeout(10_000);
    while (!readiness.aborted) {
      try {
        if ((await fetch(`${url}/health`, { signal: readiness })).ok) return { url, process: child };
      } catch {
        await new Promise((resolveWait) => setTimeout(resolveWait, 50));
      }
    }
    throw new Error('Agent-core smoke health endpoint did not become ready');
  } catch (error) {
    child.kill();
    throw error;
  }
}

describe('Identity provider checks (PID-00042, PID-00048 S03)', () => {
  let pg: IdentityPostgres;
  let pool: Pool;
  let app: Awaited<ReturnType<typeof createServiceApp>>;
  let baseUrl: string;
  let fixture: Server | undefined;
  let agentCore: ChildProcess | undefined;
  let agentCoreUrl: string | undefined;
  let outcome: 'valid' | 'invalid' | 'timeout' = 'valid';

  beforeAll(async () => {
    pg = await startIdentityPostgres();
    await pg.createDatabase(DB);
    await runMigrations(pg.url(DB));
    pool = new Pool({ connectionString: pg.url(DB, 'app') });
    vi.stubEnv('DATABASE_APP_URL', pg.url(DB, 'app'));
    vi.stubEnv('DATABASE_SYSTEM_URL', pg.url(DB, 'system'));
    vi.stubEnv('IDENTITY_LOCAL_KEK', randomBytes(32).toString('base64'));
    vi.stubEnv('IDENTITY_LOCAL_KEK_ID', 's03-smoke-kek');
    vi.stubEnv('SERVICE_AUTH_PRIVATE_KEY', JSON.stringify(KEY_PAIRS.identity.privateKey.export({ format: 'jwk' })));
    vi.stubEnv('SERVICE_AUTH_PUBLIC_KEYS', keys);

    app = await createServiceApp(AppModule, manifest);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    if (LIVE) {
      const live = await startAgentCore(baseUrl);
      agentCore = live.process;
      agentCoreUrl = live.url;
      vi.stubEnv('AGENT_CORE_INTERNAL_URL', live.url);
    } else {
      fixture = createServer((request, response) => {
        if (request.url !== '/internal/provider-connections/test' || request.method !== 'POST') {
          response.writeHead(404).end();
          return;
        }
        const testedAt = new Date().toISOString();
        const body = outcome === 'timeout' ? { status: 'Untested', testedAt, error: { code: 'timeout' } }
          : outcome === 'invalid' ? { status: 'Invalid', testedAt, error: { code: 'auth_failed' } }
            : { status: 'Valid', testedAt, models: [{ id: 's03-test-model', verified: true }] };
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      });
      await new Promise<void>((ok) => fixture?.listen(0, '127.0.0.1', ok));
      const address = fixture.address();
      if (!address || typeof address === 'string') throw new Error('Agent-core fixture is missing its port');
      vi.stubEnv('AGENT_CORE_INTERNAL_URL', `http://127.0.0.1:${address.port}`);
    }
  });

  afterAll(async () => {
    agentCore?.kill();
    if (fixture) await new Promise<void>((resolveClose) => fixture?.close(() => resolveClose()));
    await app?.close();
    await pool?.end();
    await pg?.stop();
    vi.unstubAllEnvs();
  });

  async function seed(
    status: 'Valid' | 'Invalid' | 'Untested',
    result: typeof outcome = 'valid',
    provider = { name: 'openai', url: 'https://provider.example/v1', key: `s03-smoke-${result}-key` },
  ) {
    outcome = result;
    const accountId = randomUUID();
    const connectionId = randomUUID();
    const actor = { type: 'researcher', accountId };
    await pg.admin(DB, `INSERT INTO app.account (id, auth_issuer, auth_subject, display_name, created_by)
      VALUES ($1, 'https://s03.invalid', $2, 'S03 test', $3)`, [accountId, accountId, actor]);
    await pg.admin(DB, `INSERT INTO app.provider_connection
      (id, account_id, name, provider, base_url, key_hint, test_status, last_tested_at, last_error, available_models, created_by)
      VALUES ($1, $2, 'S03 test', $5, $6, 'test', $3,
              '2026-12-01 00:00:00Z', '{"code":"auth_failed"}', '[{"id":"old-model"}]', $4)`,
    [connectionId, accountId, status, actor, provider.name, provider.url]);
    await withAccountTransaction(drizzle(pool), accountId, (tx) =>
      app.get(ProviderSecretService).store(tx, { accountId, connectionId, apiKey: provider.key }));
    return { accountId, connectionId };
  }

  const envelopePath = (id: string) => `${baseUrl}/internal/provider-connections/${id}/secret`;
  const checkPath = (id: string) => `${baseUrl}/provider-connections/${id}/test`;

  it.runIf(LIVE_PROVIDER)('lists models through the configured provider or proxy', async () => {
    if (!PROVIDER_NAME || !PROVIDER_URL || !PROVIDER_KEY || new URL(PROVIDER_URL).hostname === 'provider.example') {
      throw new Error('S03 smoke needs a configured provider or proxy');
    }
    const { accountId, connectionId } = await seed('Untested', 'valid', {
      name: PROVIDER_NAME, url: PROVIDER_URL, key: PROVIDER_KEY,
    });
    const response = await fetch(checkPath(connectionId), { method: 'POST', headers: await auth('gateway', accountId) });
    const result = await response.json() as { testStatus?: string; availableModels?: unknown[] };
    expect(response.status).toBe(200);
    expect(result.testStatus).toBe('Valid');
    expect(result.availableModels?.length).toBeGreaterThan(0);
    expect(JSON.stringify(result).includes(PROVIDER_KEY)).toBe(false);
  });

  it.runIf(LIVE)('accepts the Identity caller on the live agent registry', async () => {
    const token = await issueServiceToken(localServiceSigner('identity', KEY_PAIRS.identity.privateKey), {
      audience: 'agent-core',
      actor: { type: 'system', component: 's03-test' },
    });
    const response = await fetch(`${agentCoreUrl}/internal/agents`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    const registry = await response.json() as { agents: unknown[] };
    expect(registry.agents).toHaveLength(9);
  });

  it('returns a no-store ciphertext envelope only to allowed services in the same account', async () => {
    const { accountId, connectionId } = await seed('Untested');
    const url = envelopePath(connectionId);
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: await auth('gateway', accountId) })).status).toBe(403);
    expect((await fetch(url, { headers: await auth('agent-core', randomUUID()) })).status).toBe(404);
    expect((await fetch(envelopePath(randomUUID()), { headers: await auth('agent-core', accountId) })).status).toBe(404);
    for (const caller of ['agent-core', 'knowledge'] as const) {
      const response = await fetch(url, { headers: await auth(caller, accountId) });
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = await response.text();
      expect(body).not.toContain('s03-smoke-valid-key');
      expect(Object.keys(JSON.parse(body)).sort()).toEqual([
        'aad', 'baseUrl', 'ciphertext', 'connectionId', 'kekKeyId', 'nonce', 'provider', 'wrappedDek',
      ]);
      expect(JSON.parse(body)).toMatchObject({ aad: `${accountId}|${connectionId}`, provider: 'openai' });
    }
  });

  it.each(['Valid', 'Invalid', 'Untested'] as const)('keeps the persisted %s state and catalog on timeout', async (status) => {
    const { accountId, connectionId } = await seed(status, 'timeout');
    const before = await pg.admin(DB, 'SELECT * FROM app.provider_connection WHERE id = $1', [connectionId]);
    const response = await fetch(checkPath(connectionId), { method: 'POST', headers: await auth('gateway', accountId) });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'service_unavailable' });
    expect(await pg.admin(DB, 'SELECT * FROM app.provider_connection WHERE id = $1', [connectionId])).toEqual(before);
    expect(await pg.admin(DB, 'SELECT 1 FROM app.outbox WHERE account_id = $1', [accountId])).toEqual([]);
  });

  it.each([['valid', 'Valid'], ['invalid', 'Invalid']] as const)('stores the %s result and atomically records an outbox event', async (result, status) => {
    const { accountId, connectionId } = await seed('Untested', result);
    const response = await fetch(checkPath(connectionId), { method: 'POST', headers: await auth('gateway', accountId) });
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain(`s03-smoke-${result}-key`);
    expect(JSON.parse(body)).toMatchObject({
      id: connectionId, testStatus: status, rowVersion: 2,
      availableModels: result === 'valid' ? [{ id: 's03-test-model', verified: true }] : [],
      ...(result === 'invalid' ? { lastError: { code: 'auth_failed' } } : {}),
    });
    expect(await pg.admin(DB, 'SELECT test_status FROM app.provider_connection WHERE id = $1', [connectionId]))
      .toEqual([{ test_status: status }]);
    expect(await pg.admin(DB, "SELECT payload->'data' AS data FROM app.outbox WHERE account_id = $1", [accountId]))
      .toEqual([{ data: { connectionId, change: 'test_status_changed', testStatus: status } }]);
  });
});
