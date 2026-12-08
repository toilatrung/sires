// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRuntimeReport, buildInventory, declaredRoutes, renderHtml, resolveItem } from '../src/api-explorer.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));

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

test('match literal routes by method and path, including controller prefixes and parameters', () => {
  assert.deepEqual(declaredRoutes('projects.controller.ts', `
@Controller('api/v1/projects')
class ProjectsController {
  @Get(':projectId') getProject() {}
  @Post() createProject() {}
}
@Controller('api/v1/accounts')
class AccountsController {
  @Get() listAccounts() {}
}
`), ['GET /api/v1/projects/{}', 'POST /api/v1/projects', 'GET /api/v1/accounts']);
  assert.deepEqual(declaredRoutes('routes.py', `
router = APIRouter(prefix="/internal")
@router.get("/projects/{projectId}", response_model=Project)
def get_project(projectId: str): ...
`), ['GET /internal/projects/{}']);
});

test('keep SIRes auth contracts separate from mock provider endpoints and health', () => {
  const inventory = buildInventory();
  const endpoints = inventory.endpoints;
  const session = endpoints.find((row) => row.scope === 'public' && row.path === '/auth/session');
  assert.ok(session);
  // Gateway contracts never count as mock or real from source alone; only health handlers are real.
  for (const row of endpoints.filter((row) => row.scope === 'public')) {
    assert.ok(['unverified', 'contract-only'].includes(row.status), `${row.id}: ${row.status}`);
  }
  const token = endpoints.find((row) => row.scope === 'oidc-provider' && row.path === '/token');
  assert.equal(token.status, 'mock');
  assert.equal(token.method, 'POST');
  assert.equal(token.service, 'oidc-mock');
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

test('show runtime evidence and compare gateway cases against Mock expectations', () => {
  const inventory = buildInventory();
  const operations = inventory.endpoints.filter((row) => row.scope === 'public' && row.operationId);
  const report = {
    environment: 'Staging',
    deployment: 'gateway-test-build',
    mockRevision: 'mock-test-build',
    checkedAt: '2026-12-05T10:00:00Z',
    endpoints: [
      {
        operationId: operations[0].operationId,
        source: 'real-gateway',
        cases: [{ name: 'Response', assertions: [{ field: 'status', mock: '200', actual: '200', match: true }] }],
      },
      {
        operationId: operations[1].operationId,
        source: 'real-gateway',
        cases: [{
          name: 'Pagination',
          actualResponse: { body: { detail: '<script>gateway data</script>' } },
          assertions: [
            { field: 'HTTP status', mock: '200', actual: '500', match: false },
            { field: '$.nextCursor', mock: 'string or null', actual: 'missing', match: false },
          ],
        }],
      },
    ],
  };
  const html = renderHtml(applyRuntimeReport(inventory, report));
  assert.match(html, /Khớp Mock/);
  assert.match(html, /Lệch Mock/);
  assert.match(html, /Chưa kiểm API thật/);
  assert.match(html, /\$\.nextCursor/);
  assert.match(html, /gateway-test-build/);
  assert.match(html, /Ca Pagination · Khác mã HTTP/);
  assert.match(html, /data-http-status="500">500/);
  assert.match(html, /Phản hồi Backend thật/);
  assert.match(html, /&lt;script&gt;gateway data&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>gateway data/);
  report.endpoints[0].source = 'mock';
  assert.throws(() => applyRuntimeReport(inventory, report), /Gateway thật/);
});
