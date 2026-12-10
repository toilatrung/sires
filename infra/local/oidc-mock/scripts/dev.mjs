#!/usr/bin/env node
// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Chạy OIDC mock ngoài Docker trên loopback cho máy Dev: `pnpm mock:oidc [--skip-build] [--manual-login]`.
// Mặc định bật đăng nhập tự động cho client `sires-gateway-local` bằng tài khoản mẫu đầu tiên (A); `--manual-login`
// giữ form để chọn tài khoản khác. Không chạy khi NODE_ENV=production; mock tự từ chối đăng nhập tự động ngoài
// `local` và loopback (src/main.ts).

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const OPTIONS = ['--skip-build', '--manual-login'];
const PORT = 9400;
const ISSUER = `http://localhost:${PORT}`;
const CLIENT_ID = 'sires-gateway-local';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(packageDir, '../../..');
const args = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (args.some((arg) => !OPTIONS.includes(arg))) fail('Dùng: pnpm mock:oidc [--skip-build] [--manual-login]');
if (process.env.NODE_ENV === 'production') fail('Không chạy OIDC mock khi NODE_ENV=production.');

async function portFree(port) {
  await new Promise((accept, reject) => {
    const server = createServer();
    server.once('error', () =>
      reject(new Error(`Cổng ${port} đang dùng (có thể là oidc-mock của pnpm local:up). Dừng tiến trình đó trước.`)),
    );
    server.listen(port, '127.0.0.1', () => server.close(accept));
  });
}

async function build() {
  const pnpm = process.env.npm_execpath;
  if (!pnpm) throw new Error('Chạy bằng pnpm mock:oidc để tự build, hoặc build trước rồi thêm --skip-build.');
  const child = spawn(process.execPath, [pnpm, 'nx', 'run', '@sires/oidc-mock:build'], {
    cwd: root,
    env: { ...process.env, NX_DAEMON: 'false', NX_NO_CLOUD: 'true' },
    stdio: 'inherit',
    windowsHide: true,
  });
  await new Promise((accept, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? accept() : reject(new Error('Build OIDC mock thất bại.'))));
  });
}

try {
  await portFree(PORT);
  if (!args.includes('--skip-build')) await build();
  const { startMock } = await import(pathToFileURL(resolve(packageDir, 'dist/main.js')).href);
  const manual = args.includes('--manual-login');
  const mock = await startMock({
    env: { ...process.env, OIDC_MOCK_ENV: 'local', OIDC_MOCK_ISSUER: ISSUER, OIDC_MOCK_PORT: String(PORT) },
    host: '127.0.0.1',
    ...(manual ? {} : { autoLoginClientId: CLIENT_ID }),
  });
  console.log(
    `OIDC mock: ${ISSUER} · ${manual ? 'đăng nhập bằng form' : `đăng nhập tự động tài khoản A cho ${CLIENT_ID}`}`,
  );
  let closing = false;
  const stop = () => {
    if (closing) return;
    closing = true;
    void mock.close().then(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
