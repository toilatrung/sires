// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Đối chiếu GET giữa Mock MSW (web dev:mock) và gateway local theo danh sách ca, ghi báo cáo runtime cho API Explorer
// (SIRES_API_RUNTIME_REPORT). Chỉ nhận origin loopback. Cách dùng ở README của package.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from '@playwright/test';
import { buildInventory } from './api-explorer.mjs';

const timeout = 10_000;
const missing = Symbol('missing');

function loopback(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Địa chỉ phải là origin HTTP(S) local.');
  }
  return url.origin;
}

function atPointer(body, pointer) {
  return pointer.slice(1).split('/').reduce((value, token) => {
    const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
    return value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : missing;
  }, body);
}

function valueType(value) {
  if (value === missing) return 'Thiếu trường';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function compare(mock, actual, checks) {
  const assertions = [{ field: 'HTTP status', mock: String(mock.status), actual: String(actual.status), match: mock.status === actual.status }];
  for (const { pointer, mode } of checks) {
    const expected = atPointer(mock.body, pointer);
    const observed = atPointer(actual.body, pointer);
    if (expected === missing) throw new Error(`Mock không có trường đã khai báo: ${pointer}`);
    const expectedType = valueType(expected);
    const actualType = valueType(observed);
    const match = mode === 'value' ? isDeepStrictEqual(expected, observed) : expectedType === actualType;
    assertions.push({
      field: pointer,
      mock: mode === 'value' ? `Giá trị Mock (${expectedType})` : expectedType,
      actual: mode === 'value' && actualType === expectedType ? (match ? 'Trùng giá trị Mock' : 'Khác giá trị Mock') : actualType,
      match,
    });
  }
  return assertions;
}

async function prepareMockPage(page, origin) {
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout });
  const session = () => page.evaluate(async (timeout) => {
    const response = await fetch('/api/v1/auth/session', { signal: AbortSignal.timeout(timeout) });
    if (response.headers.get('x-sires-mock') !== 'getSession') throw new Error('MSW không xác nhận phiên demo.');
    return response.status;
  }, timeout);
  const status = await session();
  if (status === 200) return;
  if (status === 401) {
    await page.goto(new URL('/sign-in', origin).href, { waitUntil: 'domcontentloaded', timeout });
    await page.getByRole('button', { name: /^(Đăng nhập bằng eTroy|Sign in with eTroy)$/ }).click({ timeout });
    await page.waitForURL(new URL('/dashboard', origin).href, { timeout });
    if (await session() === 200) return;
  }
  throw new Error('MSW không tạo được phiên demo.');
}

async function main() {
  const [configPath, outputPath, ...extra] = process.argv.slice(2);
  if (!configPath || !outputPath || extra.length) throw new Error('Dùng: pnpm api:compare <cases.json> <report.json>');
  const { mockOrigin, gatewayOrigin, environment, deployment, mockRevision, cases } = JSON.parse(await readFile(configPath, 'utf8'));
  if (![environment, deployment, mockRevision].every(value => typeof value === 'string' && value.trim())
    || !Array.isArray(cases) || !cases.length) throw new Error('Cần khai báo environment, deployment, mockRevision và cases.');
  const mockBase = loopback(mockOrigin);
  const gatewayBase = loopback(gatewayOrigin);
  if (mockBase === gatewayBase) throw new Error('Mock và Gateway cần hai origin riêng.');
  const operations = new Map(buildInventory().endpoints.filter(row => row.scope === 'public' && row.method === 'GET').map(row => [row.operationId, row]));
  for (const { name, operationId, path, checks, captureResponse } of cases) {
    const operation = operations.get(operationId);
    const url = new URL(path, gatewayBase);
    const segments = url.pathname.split('/');
    const template = ('/api/v1' + (operation?.path ?? '')).split('/');
    if (typeof name !== 'string' || !name.trim() || typeof path !== 'string' || !path.startsWith('/api/v1/') || url.origin !== gatewayBase
      || url.hash || !operation || segments.length !== template.length
      || !template.every((segment, index) => /^\{[^}]+\}$/.test(segment) ? Boolean(segments[index]) : segment === segments[index])
      || (captureResponse !== undefined && typeof captureResponse !== 'boolean')
      || !Array.isArray(checks) || !checks.every(check => typeof check.pointer === 'string' && check.pointer.startsWith('/')
        && ['type', 'value'].includes(check.mode))) throw new Error(`Ca GET không hợp lệ: ${operationId}.`);
  }
  const records = new Map();
  const blocked = new Set();
  let incomplete = false;
  const browser = await chromium.launch({ channel: process.env.SIRES_COMPARE_BROWSER });
  try {
    const page = await browser.newPage();
    await prepareMockPage(page, mockBase);
    for (const { name, operationId, path, checks, captureResponse } of cases) {
      try {
        const mock = await page.evaluate(async ({ path, timeout }) => {
          const response = await fetch(path, { redirect: 'manual', signal: AbortSignal.timeout(timeout) });
          return { status: response.status, operation: response.headers.get('x-sires-mock'), body: await response.json().catch(() => null) };
        }, { path, timeout });
        if (mock.operation !== operationId) throw new Error('MSW không xác nhận đúng operation.');
        const headers = { accept: 'application/json' };
        if (process.env.SIRES_GATEWAY_TEST_COOKIE) headers.cookie = process.env.SIRES_GATEWAY_TEST_COOKIE;
        const response = await fetch(new URL(path, gatewayBase), { headers, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
        if (response.headers.has('x-sires-mock') || /mock/i.test(response.headers.get('x-sires-api-source') ?? '')) {
          throw new Error('Gateway đang trả dữ liệu Mock.');
        }
        const json = await response.json().then(body => ({ body }), () => undefined);
        const body = json?.body ?? null;
        const declared = operations.get(operationId).responses.some(({ code }) => code === String(response.status) || code === '2XX');
        const entry = records.get(operationId) ?? { operationId, source: 'real-gateway', cases: [], verified: false };
        entry.verified ||= response.ok && declared && (json !== undefined || response.status === 204);
        const assertions = compare(mock, { status: response.status, body }, checks);
        entry.cases.push({ name, assertions, ...(captureResponse && json ? { actualResponse: json } : {}) });
        records.set(operationId, entry);
        if (assertions.some(assertion => !assertion.match)) incomplete = true;
      } catch (error) {
        incomplete = true;
        blocked.add(operationId);
        console.error(`${operationId} / ${name}: ${error.message}`);
      }
    }
  } finally {
    await browser.close();
  }
  const endpoints = [];
  for (const { verified, ...entry } of records.values()) {
    if (verified) endpoints.push(blocked.has(entry.operationId) ? { ...entry, cases: [] } : entry);
    else {
      incomplete = true;
      console.error(`${entry.operationId}: chưa xác minh được phản hồi Gateway thành công theo hợp đồng.`);
    }
  }
  const output = resolve(outputPath);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ environment, deployment, mockRevision, checkedAt: new Date().toISOString(), endpoints }, null, 2) + '\n');
  console.log(`${endpoints.length}/${new Set(cases.map(({ operationId }) => operationId)).size} endpoint được xác minh · ${output}`);
  if (incomplete) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
