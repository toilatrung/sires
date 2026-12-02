#!/usr/bin/env node
// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const providerOnly = process.argv.includes('--provider-only');
const skipBuild = process.argv.includes('--skip-build');
const manualLogin = process.argv.includes('--manual-login');
if (process.argv.slice(2).some((arg) => !['--provider-only', '--skip-build', '--manual-login'].includes(arg))) {
  throw new Error('Dùng: pnpm dev:mock [--skip-build] [--manual-login] hoặc pnpm mock:oidc');
}
if (process.env.NODE_ENV === 'production') throw new Error('Không chạy mock trong production.');
const env = {
  ...process.env,
  NODE_ENV: 'development',
  SIRES_AUTH_MODE: 'mock',
  SIRES_MOCK_ISSUER: 'http://localhost:9400',
  OIDC_MOCK_ENV: 'local',
  OIDC_MOCK_ISSUER: 'http://localhost:9400',
  OIDC_MOCK_PORT: '9400',
  SIRES_MOCK_APP_ORIGIN: 'http://localhost:5173',
  SIRES_MOCK_CLIENT_ID: 'sires-gateway-local',
  SIRES_MOCK_CLIENT_SECRET: 'sires-local-gateway-secret',
  SIRES_MOCK_DATABASE_URL:
    process.env.SIRES_MOCK_DATABASE_URL ?? 'postgresql://sires:sires-local@127.0.0.1:5432/sires_gateway',
  VITE_AUTH_MODE: 'mock',
  SIRES_GATEWAY_URL: 'http://127.0.0.1:3000',
  PORT: '3000',
  NX_DAEMON: 'false',
  NX_NO_CLOUD: 'true',
};
const children = new Set();
let provider;
let closing = false;

async function stop(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill('SIGTERM');
  await provider?.close();
  // Child servers are direct Node processes and receive their own termination signal.
  process.exitCode = code;
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

function start(args, cwd = root) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  children.add(child);
  child.on('error', (error) => {
    console.error(error.message);
    void stop(1);
  });
  child.on('exit', (code) => {
    children.delete(child);
    if (!closing) void stop(code ?? 1);
  });
  return child;
}

async function available(port) {
  await new Promise((accept, reject) => {
    const server = createServer();
    server.once('error', () =>
      reject(new Error(`Cổng ${port} đang dùng. Dừng tiến trình đang dùng cổng trước khi chạy mock.`)),
    );
    server.listen(port, '127.0.0.1', () => server.close(accept));
  });
}

async function ensurePostgres() {
  const gatewayRequire = createRequire(resolve(root, 'apps/gateway/package.json'));
  const { Client } = gatewayRequire('pg');
  async function probe() {
    const client = new Client({ connectionString: env.SIRES_MOCK_DATABASE_URL, connectionTimeoutMillis: 1500 });
    try {
      await client.connect();
      await client.query('SELECT 1');
      return true;
    } catch {
      return false;
    } finally {
      await client.end().catch(() => {});
    }
  }
  if (await probe()) return;
  if (!process.env.SIRES_MOCK_DATABASE_URL) {
    console.log('Đang khởi động PostgreSQL local hiện có…');
    const child = spawn(process.execPath, ['scripts/development/local-env.mjs', 'up', 'postgres'], {
      cwd: root,
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    children.add(child);
    await new Promise((accept, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => {
        children.delete(child);
        code === 0 ? accept() : reject(new Error('Không khởi động được PostgreSQL local.'));
      });
    });
  }
  if (!(await probe()))
    throw new Error('Không kết nối được PostgreSQL mock. Kiểm tra SIRES_MOCK_DATABASE_URL và database sires_gateway.');
}

try {
  for (const port of providerOnly ? [9400] : [9400, 3000, 5173]) await available(port);
  if (!skipBuild) {
    const pnpm = process.env.npm_execpath;
    if (!pnpm) throw new Error('Chạy bằng pnpm dev:mock hoặc pnpm mock:oidc để tự build dependency.');
    const args = providerOnly
      ? ['nx', 'run', '@sires/oidc-mock:build']
      : ['nx', 'run-many', '-t', 'build', '-p', '@sires/gateway', '@sires/oidc-mock'];
    const build = spawn(process.execPath, [pnpm, ...args], { cwd: root, env, stdio: 'inherit', windowsHide: true });
    await new Promise((accept, reject) => {
      build.once('error', reject);
      build.once('exit', (code) => (code === 0 ? accept() : reject(new Error('Build mock thất bại.'))));
    });
  }
  if (closing) process.exit(0);
  if (!providerOnly) await ensurePostgres();
  const { startMock } = await import(pathToFileURL(resolve(root, 'infra/local/oidc-mock/dist/main.js')).href);
  provider = await startMock({
    env,
    host: '127.0.0.1',
    ...(!providerOnly && !manualLogin ? { autoLoginClientId: env.SIRES_MOCK_CLIENT_ID } : {}),
  });
  console.log('eTroyOne Mock: http://localhost:9400');
  if (!providerOnly) {
    start(['dist/main.js'], resolve(root, 'apps/gateway'));
    const deadline = Date.now() + 15_000;
    let ready = false;
    while (!closing && Date.now() < deadline) {
      try {
        const response = await fetch('http://127.0.0.1:3000/health', { signal: AbortSignal.timeout(500) });
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {
        /* Gateway is still starting. */
      }
      await new Promise((accept) => setTimeout(accept, 200));
    }
    if (!ready) throw new Error('Gateway chưa sẵn sàng sau 15 giây.');
    const webRequire = createRequire(resolve(root, 'apps/web/package.json'));
    start(
      [resolve(dirname(webRequire.resolve('vite/package.json')), 'bin/vite.js'), '--host', '127.0.0.1', '--strictPort'],
      resolve(root, 'apps/web'),
    );
    console.log(
      'SIRes Mock: http://localhost:5173 · tài khoản và phiên lưu trong PostgreSQL local (schema mock_auth).',
    );
  }
} catch (error) {
  console.error(error.message);
  await stop(1);
}
