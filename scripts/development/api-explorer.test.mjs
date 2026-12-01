// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInventory, renderHtml, resolveItem } from './api-explorer.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('resolve refs relative to each document, including escaped JSON Pointer keys', () => {
  const files = {
    'contract/paths.yaml': { '/auth/login': { $ref: '../shared.yaml#/a~0b' } },
    'shared.yaml': { 'a~b': { get: { operationId: 'login' } } },
  };
  const result = resolveItem({ $ref: 'contract/paths.yaml#/~1auth~1login' }, 'openapi.yaml', (file) => files[file]);
  assert.equal(result.item.get.operationId, 'login');
  assert.equal(result.file, 'shared.yaml');
  assert.throws(() => resolveItem({ $ref: 'https://example.test/api' }, 'openapi.yaml', () => ({})), /mạng/);
});

test('reject broken and circular refs rather than silently omitting endpoints', () => {
  const doc = { a: { $ref: '#/b' }, b: { $ref: '#/a' } };
  assert.throws(() => resolveItem({ $ref: '#/a' }, 'api.yaml', () => doc), /vòng/);
  assert.throws(() => resolveItem({ $ref: '#/missing' }, 'api.yaml', () => doc), /Không tìm/);
});

test('keep SIRes auth contracts separate from mock provider endpoints and health', () => {
  const inventory = buildInventory();
  const endpoints = inventory.endpoints;
  const session = endpoints.find((row) => row.scope === 'public' && row.path === '/auth/session');
  assert.ok(session);
  assert.equal(session.status, 'mock');
  assert.equal(
    endpoints.find((row) => row.scope === 'public' && row.path === '/me' && row.method === 'GET').status,
    'mock',
  );
  assert.equal(
    endpoints.find((row) => row.scope === 'public' && row.path === '/me/profile' && row.method === 'PATCH').status,
    'contract-only',
  );
  const token = endpoints.find((row) => row.scope === 'oidc-provider' && row.path === '/token');
  assert.equal(token.status, 'mock');
  assert.equal(token.method, 'POST');
  assert.ok(token.service.includes('eTroyOne'));
  assert.ok(endpoints.some((row) => row.scope === 'internal'));
  const browserProfile = endpoints.find((row) => row.scope === 'browser-msw' && row.operationId === 'updateProfile');
  assert.equal(browserProfile.status, 'mock');
  assert.ok(browserProfile.evidence.some((file) => file.endsWith('/settings/__mocks__/mocks.config.json')));
  assert.ok(endpoints.some((row) => row.status === 'real'));
  assert.equal(endpoints.filter((row) => row.status === 'real' && row.path !== '/health').length, 0);
  assert.equal(new Set(endpoints.map((row) => row.id)).size, endpoints.length);
  assert.equal(
    Object.values(inventory.counts).reduce((a, b) => a + b, 0),
    endpoints.length,
  );
  for (const row of endpoints) for (const file of row.evidence) assert.ok(existsSync(resolve(root, file)), file);
});

test('escape contract text in the offline report to prevent script injection', () => {
  const inventory = buildInventory();
  inventory.endpoints[0].summary = '<script>alert("x")</script>';
  inventory.endpoints[0].servers = ['http://example.test/<img onerror="alert(1)">'];
  const html = renderHtml(inventory);
  assert.ok(!html.includes('<script>alert('));
  assert.ok(!html.includes('<img onerror='));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('id="search"'));
  assert.ok(html.includes('id="status"'));
  assert.ok(html.includes('id="scope"'));
});

test('show the mock data deployment and shortcuts to each kind of API', () => {
  const inventory = buildInventory();
  const html = renderHtml(inventory);
  assert.ok(html.includes('Mock data đã triển khai'));
  assert.ok(html.includes('API hạ tầng thật (' + inventory.counts.real + ')'));
  assert.ok(html.includes('data-filter-status="mock" data-filter-scope="public"'));
  assert.ok(html.includes('data-filter-status="mock" data-filter-scope="oidc-provider"'));
  assert.ok(html.includes('data-filter-status="mock" data-filter-scope="browser-msw"'));
  assert.ok(html.includes('Schema mock_auth trong sires_gateway'));
});
