#!/usr/bin/env node
// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { copyFileSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { describeOperation } from '../../apps/web/src/shell/mock/generate.mjs';
import { listOperations, loadSpec } from '../../apps/web/src/shell/mock/generator/openapi.mjs';
import { createSampler } from '../../apps/web/src/shell/mock/generator/sample.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
export const LABELS = {
  real: 'API thật · hạ tầng',
  mock: 'Mock · dữ liệu giả lập',
  'contract-only': 'Chỉ có đặc tả',
  unverified: 'Chưa xác minh',
};
const read = (file) => readFileSync(resolve(ROOT, file), 'utf8');
const slash = (file) => file.replaceAll('\\', '/');

function* sourceFiles(directory) {
  for (const entry of readdirSync(resolve(ROOT, directory), { withFileTypes: true })) {
    const file = `${directory}/${entry.name}`;
    if (entry.isDirectory()) yield* sourceFiles(file);
    else if (/\.(ts|tsx|py)$/.test(entry.name) && !/\.(spec|test)\./.test(entry.name)) yield file;
  }
}

export function resolveItem(item, file, load, seen = new Set()) {
  if (!item?.$ref) return { item, file };
  const key = `${file}:${item.$ref}`;
  if (seen.has(key)) throw new Error(`Tham chiếu vòng: ${key}`);
  seen.add(key);
  const [target, pointer = ''] = item.$ref.split('#');
  if (/^[a-z]+:/i.test(target)) throw new Error(`Không đọc ref từ mạng: ${target}`);
  const next = target ? slash(relative(ROOT, resolve(ROOT, dirname(file), target))) : file;
  if (next.startsWith('../')) throw new Error(`Ref ngoài repo: ${next}`);
  let value = load(next);
  for (const segment of pointer.replace(/^\//, '').split('/').filter(Boolean)) {
    value = value?.[decodeURIComponent(segment).replaceAll('~1', '/').replaceAll('~0', '~')];
  }
  if (!value) throw new Error(`Không tìm được ref: ${key}`);
  return resolveItem(value, next, load, seen);
}

export function buildInventory() {
  const publicSpec = loadSpec();
  const sampler = createSampler(publicSpec);
  const mockExamples = new Map(listOperations(publicSpec).map((operation) => [
    operation.operationId,
    Object.entries(describeOperation(publicSpec, sampler, operation).responses)
      .filter(([, response]) => response.body !== undefined)
      .map(([status, response]) => ({ status, body: response.body })),
  ]));
  const cache = new Map();
  const load = (file) => {
    if (!cache.has(file)) cache.set(file, parse(read(file)));
    return cache.get(file);
  };
  const sources = readdirSync(resolve(ROOT, 'apps'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      try {
        return [...sourceFiles(`apps/${entry.name}/src`)];
      } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
    })
    .map((file) => ({ file, text: read(file) }));
  // Conservative: finding a handler/router never proves that its dependencies or data are real.
  const candidates = sources.filter(
    ({ file, text }) =>
      !file.startsWith('apps/gateway/src/mock-auth/') &&
      /@(Controller|Get|Post|Put|Patch|Delete|Head|Options)\s*\(|@\w+\.(get|post|put|patch|delete)\s*\(|\.include_router\((?!health_router)/.test(
        text,
      ),
  );
  const rows = [];
  const mockConfig = 'apps/gateway/src/mock-auth/mock-auth.config.ts';
  const mockController = 'apps/gateway/src/mock-auth/mock-auth.controller.ts';
  const mockOperations = new Map(
    [...read(mockConfig).matchAll(/\{\s*method: '(GET|POST)',\s*path: '([^']+)',\s*operationId: '([^']+)'/g)].map(
      (match) => [`${match[1]} ${match[2]}`, match[3]],
    ),
  );
  if (
    !sources.some(
      ({ file, text }) =>
        file === 'apps/gateway/src/app.module.ts' && text.includes('MockAuthModule.forEnvironment(process.env)'),
    )
  ) {
    throw new Error('MockAuthModule chưa được nối vào gateway; cần rà lại danh mục.');
  }
  const browserRegistry = 'apps/web/src/shell/mock/runtime.ts';
  const browserEntry = 'apps/web/src/mocks/index.ts';
  const browserMock = sources.some(({ file, text }) => file === browserEntry && text.includes('startMockWorker'));
  const featureConfigs = readdirSync(resolve(ROOT, 'apps/web/src/features'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const file = 'apps/web/src/features/' + entry.name + '/__mocks__/mocks.config.json';
      try {
        return [{ file, config: JSON.parse(read(file)) }];
      } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
    });
  const documents = [
    'docs/api-design/openapi.yaml',
    ...readdirSync(resolve(ROOT, 'docs/api-design/internal'))
      .filter((file) => file.endsWith('.yaml'))
      .map((file) => `docs/api-design/internal/${file}`),
  ];
  for (const file of documents) {
    const doc = load(file);
    if (!doc.openapi || !doc.paths) continue;
    const scope = file.endsWith('/openapi.yaml') ? 'public' : 'internal';
    const service = scope === 'public' ? 'gateway' : file.split('/').at(-1).replace('.yaml', '');
    for (const [path, rawItem] of Object.entries(doc.paths)) {
      const resolved = resolveItem(rawItem, file, load);
      for (const [method, operation] of Object.entries(resolved.item)) {
        if (!METHODS.has(method)) continue;
        const handlers = candidates.filter((source) => source.file.startsWith(`apps/${service}/`));
        const mock =
          scope === 'public' && mockOperations.get(`${method.toUpperCase()} ${path}`) === operation.operationId;
        const row = {
          scope,
          service,
          method: method.toUpperCase(),
          path,
          operationId: operation.operationId ?? '',
          tags: operation.tags ?? [],
          summary: (operation.summary ?? '').replaceAll('eTroy OIDC', 'eTroyOne'),
          responses: Object.entries(operation.responses ?? {}).map(([code, response]) => ({
            code,
            description: resolveItem(response, resolved.file, load).item.description ?? '',
          })),
          status: mock ? 'mock' : handlers.length ? 'unverified' : 'contract-only',
          dataSource: mock
            ? 'PostgreSQL local lưu tài khoản mẫu và phiên; provider eTroyOne là mock, luồng OIDC thực thi bằng openid-client.'
            : 'Chưa xác minh dữ liệu thật; không tự động chuyển sang mock.',
          reason: mock
            ? 'Bật bằng SIRES_AUTH_MODE=mock. Có alias /auth/* và /api/v1/auth/*; header X-SIRes-API-Source: mock. Không gọi identity thật.'
            : handlers.length
              ? 'Có handler/router cần đối chiếu đăng ký, dependency và nguồn dữ liệu.'
              : 'Có hợp đồng; chưa thấy handler nghiệp vụ trong src của service ở lần quét này.',
          evidence: [
            resolved.file,
            ...(mock
              ? [
                  mockConfig,
                  mockController,
                  'apps/gateway/src/mock-auth/mock-auth.service.ts',
                  'apps/gateway/src/mock-auth/mock-auth.store.ts',
                  'apps/gateway/src/mock-auth/mock-auth.spec.ts',
                ]
              : handlers.map((source) => source.file)),
          ],
          servers: mock
            ? ['http://localhost:5173/api/v1', 'http://127.0.0.1:3000/api/v1']
            : (operation.servers ?? resolved.item.servers ?? doc.servers ?? []).map((server) => server.url),
        };
        rows.push(row);
        if (scope === 'public' && browserMock) {
          const matches = featureConfigs.filter(({ config }) =>
            (config.operations ?? []).includes(operation.operationId) ||
            (config.tags ?? []).some((tag) => (operation.tags ?? []).includes(tag)),
          );
          rows.push({
            ...row,
            scope: 'browser-msw',
            service: 'web',
            status: 'mock',
            mockExamples: mockExamples.get(operation.operationId) ?? [],
            dataSource: 'Fixture hoặc phản hồi sinh từ OpenAPI trong Service Worker (MSW).',
            reason: 'Chế độ mock giao diện riêng. Các operation không có override dùng fallback; không chạy cùng chế độ OIDC mock.',
            evidence: [resolved.file, browserEntry, browserRegistry, ...matches.map(({ file }) => file)],
            servers: ['http://127.0.0.1:5175/api/v1'],
          });
        }
      }
    }
  }
  for (const { file, text } of sources) {
    const tsHealth = /HealthModule\.forService\(manifest\)/.test(text);
    const pyHealth = /app\.include_router\(health_router\(SERVICE\)\)/.test(text);
    if (!tsHealth && !pyHealth) continue;
    rows.push({
      scope: 'infrastructure',
      service: file.split('/')[1],
      method: 'GET',
      path: '/health',
      operationId: '',
      summary: 'Kiểm tra tiến trình service',
      status: 'real',
      dataSource: 'Handler thật; trả trạng thái tiến trình, không chứng minh DB, OIDC hoặc dữ liệu nghiệp vụ.',
      reason: 'Health handler đã đăng ký trong entry point/module; chưa probe deployment.',
      evidence: [file, tsHealth ? 'libs/ts/platform/src/health.ts' : 'libs/py/sires_common/src/sires_common/health.py'],
      servers: file.startsWith('apps/gateway/') ? ['http://127.0.0.1:3001'] : [],
    });
  }
  const providerFile = 'infra/local/oidc-mock/src/provider.ts';
  const providerMain = 'infra/local/oidc-mock/src/main.ts';
  const providerRoutes = read(providerFile).match(/export const ROUTES = \{([\s\S]*?)\} as const;/)?.[1];
  if (!providerRoutes) throw new Error('Không tìm thấy registry route của eTroyOne Mock.');
  const methods = {
    authorization: ['GET'],
    token: ['POST'],
    userinfo: ['GET', 'POST'],
    jwks: ['GET'],
    revocation: ['POST'],
    end_session: ['GET', 'POST'],
  };
  const providerEndpoints = [
    ['GET', '/.well-known/openid-configuration'],
    ['GET', '/health'],
    ...[...providerRoutes.matchAll(/(\w+): '([^']+)'/g)].flatMap(([, name, path]) =>
      methods[name].map((method) => [method, path]),
    ),
  ];
  for (const [method, path] of providerEndpoints) {
    rows.push({
      scope: 'oidc-provider',
      service: 'eTroyOne Mock',
      method,
      path,
      operationId: '',
      summary: 'Giao diện chuẩn của provider eTroyOne giả lập',
      status: 'mock',
      dataSource: 'Tài khoản A/B từ fixture local; phiên, khóa và token của provider theo vòng đời tiến trình.',
      reason: 'Provider PID-00160 được dùng bởi pnpm dev:mock ở local.',
      evidence: [providerFile, providerMain, 'infra/local/oidc-mock/README.md', 'infra/local/oidc-mock/test/flow.spec.ts'],
      servers: ['http://localhost:9400'],
    });
  }
  const keys = new Set();
  for (const row of rows) {
    row.id = `${row.scope}:${row.service}:${row.method}:${row.path}`;
    if (keys.has(row.id)) throw new Error(`Endpoint trùng: ${row.id}`);
    keys.add(row.id);
  }
  return {
    generatedAt: new Date().toISOString(),
    basis: 'Đối chiếu source và OpenAPI trong checkout hiện tại; chưa xác minh deployment hay dữ liệu qua runtime.',
    counts: Object.fromEntries(
      Object.keys(LABELS).map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
    review: {
      conclusion:
        'Chạy local bằng pnpm dev:mock. Đăng nhập OIDC, session, CSRF và logout có handler; nguồn tài khoản, phiên và provider đều là mock. Không cần eTroyOne deploy.',
      evidence: [
        'scripts/development/README.md',
        'apps/gateway/src/mock-auth/mock-auth.spec.ts',
        'infra/local/oidc-mock/README.md',
      ],
      implemented: [
        { title: 'Provider eTroyOne Mock', text: 'PID-00160 chạy tại localhost:9400 với hai tài khoản mẫu A/B. Provider sinh ID token, access token, refresh token và khóa ký cho môi trường local.' },
        { title: 'Gateway và PostgreSQL', text: 'Gateway xử lý đăng nhập, callback, phiên, hồ sơ chỉ đọc và đăng xuất. PKCE, state, nonce và JWKS bảo vệ luồng OIDC. Schema mock_auth trong sires_gateway lưu account theo issuer/sub, callback đang chờ và phiên. ID phiên được băm. Callback và phiên chứa token được mã hóa. Refresh dùng khóa dòng PostgreSQL. Logout kiểm Origin và CSRF rồi xóa phiên.' },
        { title: 'Dữ liệu demo trên web', text: 'Service Worker (MSW) trả fixture của từng khu vực hoặc phản hồi mẫu sinh từ OpenAPI. Chế độ này chạy riêng với chế độ OIDC local.' },
      ],
      pending: 'eTroyOne và Identity thật vẫn cần xác minh khi dịch vụ thật khả dụng. Kết quả health chỉ chứng minh có handler hạ tầng trong repo.',
    },
    endpoints: rows.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

function evidenceLink(file) {
  const href = file.split('/').map(encodeURIComponent).join('/');
  return `<a href="evidence/${escape(href)}">${escape(file)}</a>`;
}

export function applyRuntimeReport(inventory, report) {
  if (!report) return inventory;
  const { environment, deployment, mockRevision, checkedAt, endpoints } = report;
  if (![environment, deployment, mockRevision].every((value) => typeof value === 'string' && value.trim())
    || !Number.isFinite(Date.parse(checkedAt)) || !Array.isArray(endpoints)) {
    throw new Error('Báo cáo runtime cần environment, deployment, mockRevision, checkedAt và endpoints.');
  }
  const publicOperations = new Map(inventory.endpoints.filter((row) => row.scope === 'public')
    .map((row) => [row.operationId, row]));
  const results = new Map();
  for (const { operationId, source, cases } of endpoints) {
    if (!publicOperations.has(operationId) || results.has(operationId) || source !== 'real-gateway' || !Array.isArray(cases)) {
      throw new Error(`Bằng chứng Gateway thật không hợp lệ cho ${operationId}.`);
    }
    const failures = [];
    const httpCases = [];
    const backendResponses = [];
    let passed = 0;
    for (const { name, assertions, actualResponse } of cases) {
      if (typeof name !== 'string' || !name.trim() || !Array.isArray(assertions) || !assertions.length) {
        throw new Error(`Ca đối chiếu không hợp lệ cho ${operationId}.`);
      }
      const failed = assertions.filter(({ field, mock, actual, match }) => {
        if (![field, mock, actual].every((value) => typeof value === 'string') || typeof match !== 'boolean') {
          throw new Error(`Assertion không hợp lệ cho ${operationId} / ${name}.`);
        }
        return !match;
      });
      if (!failed.length) passed++;
      failures.push(...failed.map((assertion) => ({ ...assertion, name })));
      const status = assertions.find(({ field, mock, actual }) =>
        field === 'HTTP status' && /^[1-5]\d{2}$/.test(mock) && /^[1-5]\d{2}$/.test(actual));
      if (status) httpCases.push({ name, mock: status.mock, actual: status.actual });
      if (actualResponse !== undefined) {
        if (!status || actualResponse === null || typeof actualResponse !== 'object' || !Object.hasOwn(actualResponse, 'body')) {
          throw new Error(`Phản hồi Backend không hợp lệ cho ${operationId} / ${name}.`);
        }
        backendResponses.push({ name, status: status.actual, body: actualResponse.body });
      }
    }
    results.set(operationId, { passed, total: cases.length, failures, httpCases, backendResponses });
  }
  return {
    ...inventory,
    runtime: { environment, deployment, mockRevision, checkedAt },
    endpoints: inventory.endpoints.map((row) => row.scope === 'public' && results.has(row.operationId)
      ? { ...row, runtimeResult: results.get(row.operationId) } : row),
  };
}

function responsePanel(title, examples, note) {
  return `<div class="mock-preview">
<div class="mock-toolbar"><div class="mock-meta"><strong>${escape(title)}</strong><span class="mock-code" data-http-status="${escape(examples[0].status)}">${escape(examples[0].status)}</span>
${examples.length > 1 ? `<select class="mock-status" aria-label="${escape(title)}">${examples.map(({ status, name }, index) =>
    `<option value="${index}" data-http-status="${escape(status)}">${escape(name ? `${name} · HTTP ${status}` : `HTTP ${status}`)}</option>`).join('')}</select>` : ''}
</div><button type="button" class="copy-mock">Sao chép JSON</button></div>
${examples.map(({ body }, index) => `<pre data-response="${index}"${index ? ' hidden' : ''}><code>${escape(JSON.stringify(body, null, 2))}</code></pre>`).join('')}
<p class="mock-source">${escape(note)}</p>
</div>`;
}

export function renderHtml(inventory) {
  const scopes = {
    public: 'Gateway công khai',
    internal: 'Service nội bộ',
    'browser-msw': 'Mock trình duyệt',
    'oidc-provider': 'eTroyOne Mock',
    infrastructure: 'Hạ tầng',
  };
  const pairingKey = (row) => JSON.stringify([row.method, row.path, row.operationId]);
  const browserMocks = new Map(inventory.endpoints.filter((row) => row.scope === 'browser-msw').map((row) => [pairingKey(row), row]));
  const gateways = new Map(inventory.endpoints.filter((row) => row.scope === 'public').map((row) => [pairingKey(row), row]));
  const groupsFor = (row) => row.tags?.length ? row.tags : [scopes[row.scope] ?? row.scope];
  const groups = [...new Set(inventory.endpoints.flatMap(groupsFor))].sort((left, right) => left.localeCompare(right, 'vi'));
  const groupCounts = new Map(groups.map((group) => [group, inventory.endpoints.filter((row) => groupsFor(row).includes(group)).length]));
  const rows = inventory.endpoints
    .map((row, index) => {
      const paired = row.scope === 'public' ? browserMocks.get(pairingKey(row))
        : row.scope === 'browser-msw' ? gateways.get(pairingKey(row)) : undefined;
      const result = row.runtimeResult ?? (row.scope === 'browser-msw' ? paired?.runtimeResult : undefined);
      const examples = row.mockExamples ?? paired?.mockExamples ?? [];
      const httpCases = result?.httpCases ?? [];
      const backendResponses = result?.backendResponses ?? [];
      const httpCase = httpCases.find(({ mock, actual }) => mock !== actual) ?? httpCases[0];
      const codeChip = (code) => `<code class="api-code" data-http-status="${escape(code)}">${escape(code)}</code>`;
      const sideStatus = (code) => {
        if (!code) return '<span class="chip contract-only">Chưa ghi nhận</span>';
        const status = Number(code);
        const label = status >= 400 ? 'Phản hồi lỗi' : status >= 300 ? 'Chuyển hướng' : status >= 200 ? 'Thành công' : 'Thông tin';
        const tone = status >= 400 ? 'pending' : status >= 200 && status < 300 ? 'real' : 'contract-only';
        return `<span class="chip ${tone}">${label}</span>${codeChip(code)}`;
      };
      const runtime = inventory.runtime;
      let preview = '';
      if (['public', 'browser-msw'].includes(row.scope)) {
        preview = backendResponses.length
          ? responsePanel('Phản hồi Backend thật', backendResponses, `${runtime.environment} · bản ${runtime.deployment} · ${runtime.checkedAt}`)
          : examples.length
            ? responsePanel('Backend API · Mẫu OpenAPI', examples, 'Phản hồi dự kiến theo hợp đồng · Chưa có JSON chạy thật')
            : '<div class="response-empty"><strong>Backend API</strong><p>Chưa có mẫu JSON hoặc phản hồi từ Gateway.</p></div>';
      }
      const prefix = ['public', 'browser-msw'].includes(row.scope) ? '/api/v1' : '';
      return `<article class="endpoint-card" data-status="${escape(row.status)}" data-scope="${escape(row.scope)}" data-method="${escape(row.method)}"
data-endpoint="${escape(row.id)}" data-groups="${escape(JSON.stringify(groupsFor(row)))}"
data-search="${escape([row.method, row.path, prefix + row.path, row.operationId, row.summary, row.service, row.scope, scopes[row.scope], ...groupsFor(row)].join(' '))}">
<div class="endpoint-head">
<h3 class="endpoint"><span class="method" data-verb="${escape(row.method)}">${escape(row.method)}</span> <a class="endpoint-path" href="#endpoint=${encodeURIComponent(row.id)}"><code>${escape(prefix + row.path)}</code></a></h3>
<strong class="chip ${escape(row.status)}">${escape(LABELS[row.status])}</strong>
</div>
<div class="endpoint-body">
<div class="endpoint-info">
${row.summary ? `<p class="endpoint-summary">${escape(row.summary)}</p>` : ''}
<dl class="endpoint-meta">
${row.operationId ? `<div><dt>operationId</dt><dd><code>${escape(row.operationId)}</code></dd></div>` : ''}
<div><dt>Service</dt><dd>${escape(row.service)}</dd></div>
<div><dt>Phạm vi</dt><dd>${escape(scopes[row.scope] ?? row.scope)}</dd></div>
</dl>
${paired || result ? `<div class="pair-summary"><strong>FE Mock ↔ BE Gateway</strong>
<span class="chip ${result?.total && !result.failures.length ? 'real' : 'pending'}">${result?.total ? (result.failures.length ? 'Lệch Mock' : 'Khớp Mock') : 'Chưa đối chiếu'}</span>
<div class="http-pair">
<div><strong>FE · Mock</strong>${sideStatus(httpCase?.mock)}</div>
<div><strong>BE · Gateway</strong>${sideStatus(httpCase?.actual)}</div>
</div>
${!httpCase && examples.length ? `<small>Mã HTTP mẫu theo OpenAPI <code>${escape(examples[0].status)}</code></small>` : ''}
${httpCase ? `<small>Ca: ${escape(httpCase.name)} · ${httpCase.mock === httpCase.actual ? 'Cùng mã HTTP' : 'Khác mã HTTP'}</small>` : ''}
${result?.total ? `<small>${result.passed}/${result.total} ca đạt</small>` : ''}
</div>` : ''}
<button type="button" class="detail-button" aria-expanded="false" aria-controls="detail-${index}">Chi tiết</button>
</div>
${preview}
</div>
<div class="detail-row" id="detail-${index}" hidden><div class="evidence">
<div class="verification">
<div><strong>Triển khai</strong> ${result ? '<span class="chip real">Đã xác minh</span>' : '<span class="chip pending">Chưa xác minh</span>'}
<p>${result ? `${escape(runtime.environment)} · bản ${escape(runtime.deployment)} · ${escape(runtime.checkedAt)}` : 'Chưa có kết quả xác minh theo môi trường.'}</p></div>
<div><strong>So với Mock</strong> ${result?.total
    ? (result.failures.length ? '<span class="chip pending">Lệch Mock</span>' : '<span class="chip real">Khớp Mock</span>')
    : paired ? '<span class="chip pending">Chưa kiểm API thật</span>' : ''}
<p>${result?.total ? `${result.passed}/${result.total} ca đạt · Mock ${escape(runtime.mockRevision)}` : paired ? 'Chuẩn đối chiếu là OpenAPI sinh Mock và kịch bản MSW của endpoint. Chưa có kết quả chạy các ca này trên Gateway thật.' : 'Danh mục chưa có cặp Gateway và MSW cho dòng này.'}</p></div>
</div>
${httpCases.length ? `<section class="comparison" aria-label="Mã HTTP theo ca">
<h2>Mã HTTP theo ca</h2>
${httpCase ? `<p class="http-summary">Ca ${escape(httpCase.name)} · ${httpCase.mock === httpCase.actual ? 'Cùng mã HTTP' : 'Khác mã HTTP'}</p>` : ''}
<table class="comparison-table">
<thead><tr><th scope="col">Ca kiểm tra</th><th scope="col">Frontend API · Mock</th><th scope="col">Backend API · Thật</th></tr></thead>
<tbody>${httpCases.map(({ name, mock, actual }) => `<tr><th scope="row">${escape(name)}</th>
<td>${codeChip(mock)}</td><td class="${mock !== actual ? 'comparison-actual' : ''}">${codeChip(actual)}</td></tr>`).join('')}</tbody></table>
</section>` : ''}
${result?.failures.length ? `<section class="comparison" aria-label="Ca bị lệch">
<h2>Ca bị lệch</h2>
<table class="comparison-table">
<thead><tr><th scope="col">Ca kiểm tra / trường</th><th scope="col">Mock yêu cầu</th><th scope="col">API thật trả về</th></tr></thead>
<tbody>${result.failures.map(({ name, field, mock, actual }) => `<tr>
<th scope="row">${escape(name)}<br><code>${escape(field)}</code></th>
<td><code>${escape(mock)}</code></td><td class="comparison-actual"><code>${escape(actual)}</code></td>
</tr>`).join('')}</tbody>
</table>
</section>` : ''}
<p><a href="#endpoint=${encodeURIComponent(row.id)}" target="_blank" rel="noopener">Mở endpoint trong tab mới ↗</a> <button type="button" class="copy-endpoint">Sao chép liên kết</button></p>
<p>Nhóm API · ${escape(groupsFor(row).join(' · '))}</p>
<p><strong>${escape(scopes[row.scope] ?? row.scope)}</strong><br>${escape(row.dataSource)}<br>${escape(row.reason)}</p>
${paired ? `<p><strong>${escape(scopes[paired.scope])} · ${escape(LABELS[paired.status])}</strong><br>${escape(paired.dataSource)}</p>` : ''}
${row.responses?.length ? `<p><strong>Phản hồi theo OpenAPI</strong></p><ul>${row.responses.map(({ code, description }) => `<li><code>${escape(code)}</code> · ${escape(description)}</li>`).join('')}</ul>` : ''}
<p><strong>Bằng chứng</strong></p>${[...new Set([...row.evidence, ...(paired?.evidence ?? [])])].map((file) => `<div>${evidenceLink(file)}</div>`).join('')}
<p>${row.servers.map(escape).join('<br>') || 'Địa chỉ phụ thuộc cấu hình chạy service.'}</p>
</div></div></article>`;
    })
    .join('');
  return `<!doctype html>
<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SIRes · API Explorer</title>
<link rel="icon" href="data:,">
<style>
:root{--ground:#f6f2ee;--surface:#fffdfa;--line:#ded7ce;--ink:#1c1b18;--muted:#56534e;--brand:#025fac;--tint:#eaf4fe;--navy:#142b43}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{font:14px/1.5 system-ui,sans-serif;background:var(--ground);color:var(--ink);margin:0}
.masthead{background:var(--navy);color:#eaf4fe}
header{border-bottom:1px solid #38536e;padding:12px max(24px,calc((100vw - 1392px)/2));display:flex;gap:10px;align-items:center}
header strong{font-size:16px;letter-spacing:.02em}header span{color:#c5d5e6}a{color:var(--brand)}
header a{margin-left:auto;color:#eaf4fe}
main{max-width:1440px;margin:auto;padding:24px}
.intro{max-width:1440px;margin:auto;padding:32px 24px 36px;background:radial-gradient(ellipse at 100% 120%,#254e75 0%,transparent 58%)}
.intro p{margin:0;color:#d1e0ef}h1{font-size:clamp(32px,5vw,54px);line-height:1.05;letter-spacing:-.045em;margin:0 0 10px}
p{margin:0 0 10px}small,.muted,footer{color:var(--muted)}
a,code,td{overflow-wrap:anywhere}
.catalog{min-width:0}
.workspace{display:grid;grid-template-columns:minmax(155px,210px) minmax(0,1fr);align-items:start;gap:24px;margin-top:24px}
.group-nav{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px;position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto}
.group-nav h2,.listing-head h2{font-size:16px;margin:0}
.group-list{display:grid;gap:3px;margin-top:8px}
.group-list button{display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;width:100%;border-color:transparent}
.group-list button[aria-pressed="true"]{background:var(--tint);color:var(--brand)}
.group-list small{font-variant-numeric:tabular-nums}
.listing-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.listing-head p{margin:0}
.endpoint-list{display:grid;gap:14px}
.endpoint-card{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--surface)}
.endpoint-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;border-bottom:1px solid var(--line);background:#eef3f8}
.endpoint{display:flex;align-items:center;gap:8px;min-width:0;margin:0}
.endpoint .method{flex:none}
.endpoint-body{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:16px;padding:16px}
.endpoint-info:only-child{grid-column:1/-1}
.endpoint-summary{font-weight:650}
.endpoint-meta{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}
.endpoint-meta>div{min-width:0;padding:5px 8px;border:1px solid var(--line);border-radius:6px}
.endpoint-meta dt{font-size:11px;color:var(--muted)}
.endpoint-meta dd{margin:0;font-weight:600;overflow-wrap:anywhere}
.pair-summary{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin:12px 0;padding:10px 12px;border:1px solid #dbe4ed;border-radius:8px;background:#f4f7fa}
.pair-summary small{flex-basis:100%;font-size:12px}
.http-pair{flex-basis:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border:1px solid #dbe4ed;border-radius:6px;background:var(--surface)}
.http-pair>div{display:grid;justify-items:start;align-content:start;gap:4px;padding:8px 10px}
.http-pair>div+div{border-left:1px solid #dbe4ed}
.http-pair strong{font-size:12px;color:var(--muted)}
.http-pair .api-code{font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}
.http-summary{padding:0 12px;color:var(--muted);font-size:12px}
.api-code{display:inline-block;border-radius:4px;padding:2px 7px;color:#234b70;background:#e7eff9}
.api-code[data-http-status^="2"]{color:#145b38;background:#e4f4eb}
.api-code[data-http-status^="4"],.api-code[data-http-status^="5"]{color:#9f1239;background:#ffe4e8}
.empty-state{border:1px solid var(--line);border-radius:10px;background:var(--surface);padding:24px}
table{width:100%;border-collapse:collapse;background:var(--surface)}
th,td{text-align:left;padding:12px;border-bottom:1px solid var(--line);vertical-align:middle}
th{background:#eee9e2;color:#44413a;font-size:13px;font-weight:700}th:first-child{width:34%}
.endpoint code{font-size:14px;font-weight:650}
.endpoint-path{color:var(--ink);text-decoration:none;min-width:0}
.endpoint-path:hover,.endpoint-path:focus-visible{color:var(--brand);text-decoration:underline;text-underline-offset:3px}
.method,.chip{display:inline-flex;align-items:center;gap:5px;border-radius:6px;padding:3px 7px;font-size:12px;font-weight:650;background:var(--tone,#eef0f2);color:var(--tone-ink,#454c55)}
.method{--tone:#365673;--tone-ink:#fff;justify-content:center;min-width:62px;padding:5px 9px;font:700 12px/1.5 ui-monospace,monospace;letter-spacing:.04em}
.method[data-verb="GET"]{--tone:#075a9c}
.method[data-verb="POST"]{--tone:#17603d}
.method[data-verb="PATCH"]{--tone:#815100}
.method[data-verb="PUT"]{--tone:#584386}
.method[data-verb="DELETE"]{--tone:#9b2540}
.real{--tone:#e4f4eb;--tone-ink:#145b38}
.mock{--tone:#fff0d6;--tone-ink:#714600}
.contract-only{--tone:#e7eefc;--tone-ink:#244d8a}
.unverified,.pending{--tone:#ffe4e8;--tone-ink:#9f1239}
.chip::before,.status-buttons button:not([data-filter-status=""])::before{content:"";width:6px;height:6px;flex:none;border-radius:50%;background:currentColor}
.status-buttons,.filters,.pager{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.toolbar{border:1px solid var(--line);border-radius:10px;background:var(--surface)}
.status-buttons{padding:14px 16px 0}.filters{padding:12px 16px 14px;align-items:end}
button,input,select{font:inherit;color:inherit;padding:8px 11px;max-width:100%;border:1px solid var(--line);border-radius:6px;background:var(--surface)}
.status-buttons button{display:inline-flex;align-items:center;gap:6px;background:var(--tone,var(--surface));color:var(--tone-ink,var(--ink));font-weight:650}
.status-buttons button[aria-pressed="true"]{box-shadow:inset 0 -2px var(--brand)}
.detail-button{color:var(--brand);font-weight:650;white-space:nowrap}
button:not(:disabled),summary{cursor:pointer}button:disabled{opacity:.5}
button:not(:disabled):hover,button[aria-pressed="true"],button[aria-expanded="true"]{border-color:var(--brand)}
button[aria-expanded="true"]{background:var(--tint)}
:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
label{display:grid;gap:4px;font-weight:650}label input,label select{font-weight:400}.filters label:first-child{flex:1;min-width:min(220px,100%)}
.pager{justify-content:space-between;padding:10px 16px;color:var(--muted)}
.page-nav,.page-numbers{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.page-numbers button{min-width:34px;font-variant-numeric:tabular-nums}
.page-numbers [aria-current="page"]{background:var(--tint);border-color:var(--brand);color:var(--brand);font-weight:700}
.detail-row{background:#eff5fb;border-top:1px solid var(--line);padding:16px}.evidence p{margin-top:8px}.evidence ul{margin:4px 0 10px}
.verification{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px}
.verification div{padding:10px 12px;background:var(--surface);border:1px solid var(--line);border-radius:6px}
.verification p{margin:4px 0 0;color:var(--muted)}
.response-empty{align-self:start;border:1px dashed var(--line);border-radius:8px;padding:12px;color:var(--muted)}
.response-empty p{margin:4px 0 0}
.mock-preview{min-width:0;align-self:start;background:#14212e;color:#edf5fe;border:1px solid #30485e;border-radius:8px;overflow:hidden}
.mock-toolbar{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px 12px;align-items:center;padding:8px 12px;background:#1d2d3e;border-bottom:1px solid #395169}
.mock-meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.mock-meta strong{color:#c7d7e6;font-size:11px;letter-spacing:.07em;text-transform:uppercase}
.mock-code{padding:2px 6px;border-radius:4px;background:#214258;color:#b7e2ff;font:650 12px/1.5 ui-monospace,monospace}
.mock-code[data-http-status^="2"]{background:#1e483b;color:#a1e6bb}
.mock-code[data-http-status^="4"],.mock-code[data-http-status^="5"]{background:#55313d;color:#ffc2cd}
.mock-toolbar button,.mock-toolbar select{color:inherit;font-size:12px;padding:4px 7px;background:#243b50;border-color:#59758f}
.mock-toolbar button{background:transparent;border-color:transparent;margin-left:auto}
.mock-preview .mock-source{margin:0;padding:6px 12px;border-top:1px solid #30485e;color:#b9cbdc;font-size:11px}
.mock-preview pre{margin:0;padding:12px;max-height:230px;overflow:auto;white-space:pre-wrap}
.mock-preview pre code{font:12px/1.55 ui-monospace,monospace}
.comparison{margin:12px 0;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--surface)}
.comparison h2{font-size:15px;margin:0;padding:10px 12px}
.comparison-table{table-layout:fixed}
.comparison-table tbody th{background:var(--surface)}
.comparison-table .comparison-actual{color:#9f1239;background:#fff1f2}
.comparison-table tbody tr:last-child>*{border-bottom:0}
footer{margin-top:20px}footer details{margin-bottom:12px}
@media(max-width:760px){
  .endpoint-body,.workspace{grid-template-columns:minmax(0,1fr)}
  main,.intro{padding:18px 16px}
  .workspace{gap:12px;margin-top:14px}
  .group-nav{position:static;max-height:none}
  .group-list{display:flex;overflow:auto}
  .group-list button{width:auto;white-space:nowrap}
  .filters label:first-child{flex-basis:100%}
  .comparison-table th,.comparison-table td{padding:6px;border-bottom:1px solid var(--line);font-size:12px}
}
@media(max-width:420px){.verification{grid-template-columns:1fr}}
</style></head><body>
<div class="masthead"><header><strong>SIRes</strong> <span>/ eTroyOne</span><a href="openapi.yaml">OpenAPI YAML</a></header>
<div class="intro"><h1>API Explorer</h1><p>${escape(inventory.basis)}</p></div></div>
<main><div class="toolbar">
<div id="status" class="status-buttons" role="group" aria-label="Lọc theo trạng thái API"><button type="button" data-filter-status="" aria-pressed="true">Tất cả · ${inventory.endpoints.length}</button>${Object.entries(inventory.counts)
    .map(([key, count]) => `<button type="button" class="${key}" data-filter-status="${key}" aria-pressed="false">${escape(LABELS[key])} · ${count}</button>`)
    .join('')}</div>
<div class="filters"><label>Tìm endpoint<input id="search" type="search" placeholder="Path, operationId hoặc service"></label>
<label>Phạm vi<select id="scope"><option value="">Tất cả</option>${[...new Set(inventory.endpoints.map((row) => row.scope))].map((scope) => `<option value="${escape(scope)}">${escape(scopes[scope] ?? scope)}</option>`).join('')}</select></label>
<label>Method<select id="method"><option value="">Tất cả</option>${[...new Set(inventory.endpoints.map((row) => row.method))].sort().map((method) => `<option>${escape(method)}</option>`).join('')}</select></label>
</div>
</div>
<div class="workspace">
<nav class="group-nav" aria-label="Nhóm API"><h2>Nhóm API</h2><div class="group-list">
<button type="button" data-group="" aria-pressed="true">Tất cả nhóm <small>${inventory.endpoints.length}</small></button>
${groups.map((group) => `<button type="button" data-group="${escape(group)}" aria-pressed="false">${escape(group)} <small>${groupCounts.get(group)}</small></button>`).join('')}
</div></nav>
<section class="catalog" aria-label="Danh mục endpoint">
<div class="listing-head"><h2 id="listing-group">Danh mục endpoint</h2><p class="muted" id="result" role="status"></p></div>
<div id="endpoint-list" class="endpoint-list">${rows}<p class="empty-state" id="empty" hidden>Không tìm thấy endpoint phù hợp.</p></div>
<div class="pager"><nav class="page-nav" aria-label="Phân trang"><button id="previous" type="button">Trang trước</button><span id="page-numbers" class="page-numbers"></span><button id="next" type="button">Trang sau</button></nav></div></section></div>
<footer><details><summary>Rà soát eTroyOne OIDC Mock</summary><p>${escape(inventory.review.conclusion)}</p><ul>${inventory.review.implemented.map(({ title, text }) => `<li><strong>${escape(title)}</strong> · ${escape(text)}</li>`).join('')}</ul>
<p>${escape(inventory.review.pending)}</p><p>${inventory.review.evidence.map(evidenceLink).join(' · ')}</p></details>
<p>Danh mục tạo lúc <time id="generated-at" datetime="${escape(inventory.generatedAt)}">${escape(inventory.generatedAt)}</time></p>
© 2026 eTroy · LicenseRef-eTroy-NC-1.0 · Non-commercial use only.</footer></main>
<script>
const search = document.getElementById('search');
const scope = document.getElementById('scope');
const method = document.getElementById('method');
const statusButtons = document.querySelectorAll('[data-filter-status]');
const groupButtons = document.querySelectorAll('[data-group]');
const listingGroup = document.getElementById('listing-group');
const endpointList = document.getElementById('endpoint-list');
const rows = [...endpointList.querySelectorAll('[data-endpoint]')];
const groupsForRow = new Map(rows.map(row => [row, JSON.parse(row.dataset.groups)]));
const result = document.getElementById('result');
const empty = document.getElementById('empty');
const previous = document.getElementById('previous');
const next = document.getElementById('next');
const pageNumbers = document.getElementById('page-numbers');
const pageSize = 20;
let page = 0;
let status = '';
let group = '';
let expanded;

function closeDetail() {
  if (!expanded) return;
  expanded.setAttribute('aria-expanded', 'false');
  document.getElementById(expanded.getAttribute('aria-controls')).hidden = true;
  expanded = undefined;
}

function renderPageNumbers(pageCount) {
  const indexes = pageCount <= 7
    ? Array.from({ length: pageCount }, (_, index) => index)
    : [...new Set([0, page - 1, page, page + 1, pageCount - 1])]
      .filter(index => index >= 0 && index < pageCount).sort((left, right) => left - right);
  pageNumbers.innerHTML = indexes.map((index, position) => {
    const gap = position > 0 && index - indexes[position - 1] > 1 ? '<span aria-hidden="true">…</span>' : '';
    const current = index === page ? ' aria-current="page"' : '';
    return gap + '<button type="button" data-page="' + index + '" aria-label="Trang ' + (index + 1) + '"' + current + '>' + (index + 1) + '</button>';
  }).join('');
}

function filter() {
  closeDetail();
  const tokens = search.value.trim().toLocaleLowerCase('vi').split(/\\s+/);
  const matching = rows.filter((row) => tokens.every((token) => row.dataset.search.toLocaleLowerCase('vi').includes(token))
    && (!status || row.dataset.status === status)
    && (!scope.value || row.dataset.scope === scope.value)
    && (!group || groupsForRow.get(row).includes(group))
    && (!method.value || row.dataset.method === method.value));
  const offset = page * pageSize;
  const end = Math.min(offset + pageSize, matching.length);
  const visible = new Set(matching.slice(offset, end));
  for (const row of rows) row.hidden = !visible.has(row);
  for (const button of statusButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.filterStatus === status));
  }
  for (const button of groupButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.group === group));
  }
  listingGroup.textContent = group || 'Danh mục endpoint';
  empty.hidden = matching.length > 0;
  previous.disabled = page === 0;
  next.disabled = end >= matching.length;
  renderPageNumbers(Math.ceil(matching.length / pageSize));
  result.textContent = matching.length ? (offset + 1) + '–' + end + ' / ' + matching.length + ' endpoint' : '0 endpoint';
}

for (const button of statusButtons) {
  button.addEventListener('click', () => {
    status = button.dataset.filterStatus;
    page = 0;
    filter();
  });
}
for (const button of groupButtons) {
  button.addEventListener('click', () => {
    group = button.dataset.group;
    page = 0;
    filter();
  });
}
for (const control of [search, scope, method]) control.addEventListener('input', () => { page = 0; filter(); });
previous.addEventListener('click', () => { page--; filter(); });
next.addEventListener('click', () => { page++; filter(); });
pageNumbers.addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]');
  if (!button) return;
  page = Number(button.dataset.page);
  filter();
  pageNumbers.querySelector('[aria-current="page"]')?.focus();
});
function toggleDetail(button) {
  const wasExpanded = expanded === button;
  closeDetail();
  if (wasExpanded) return;
  expanded = button;
  button.setAttribute('aria-expanded', 'true');
  document.getElementById(button.getAttribute('aria-controls')).hidden = false;
}
endpointList.addEventListener('click', (event) => {
  const button = event.target.closest('.detail-button');
  if (button) toggleDetail(button);
  const link = event.target.closest('.endpoint-path');
  if (link?.hash === location.hash) openLinkedEndpoint();
});
endpointList.addEventListener('change', (event) => {
  const select = event.target.closest('.mock-status');
  if (!select) return;
  const preview = select.closest('.mock-preview');
  const code = preview.querySelector('.mock-code');
  const status = select.selectedOptions[0].dataset.httpStatus;
  code.textContent = status;
  code.dataset.httpStatus = status;
  for (const panel of preview.querySelectorAll('[data-response]')) {
    panel.hidden = panel.dataset.response !== select.value;
  }
});
endpointList.addEventListener('click', async (event) => {
  const button = event.target.closest('.copy-mock, .copy-endpoint');
  if (!button) return;
  const isEndpoint = button.classList.contains('copy-endpoint');
  const content = isEndpoint ? button.previousElementSibling.href
    : button.closest('.mock-preview').querySelector('[data-response]:not([hidden]) code').textContent;
  try {
    await navigator.clipboard.writeText(content);
    button.textContent = 'Đã sao chép';
  } catch {
    button.textContent = 'Sao chép thất bại';
  }
  setTimeout(() => { button.textContent = isEndpoint ? 'Sao chép liên kết' : 'Sao chép JSON'; }, 1500);
});
function openLinkedEndpoint() {
  const hash = location.hash;
  if (!hash.startsWith('#endpoint=')) return;
  const position = rows.findIndex(row => '#endpoint=' + encodeURIComponent(row.dataset.endpoint) === hash);
  if (position < 0) return;
  for (const control of [search, scope, method]) control.value = '';
  status = '';
  group = '';
  page = Math.floor(position / pageSize);
  filter();
  const button = rows[position].querySelector('.detail-button');
  toggleDetail(button);
  button.focus({ preventScroll: true });
  button.scrollIntoView({ block: 'center' });
}
window.addEventListener('hashchange', openLinkedEndpoint);
const generatedAt = document.getElementById('generated-at');
generatedAt.textContent = new Intl.DateTimeFormat('vi', { dateStyle: 'medium', timeStyle: 'short' })
  .format(new Date(generatedAt.dateTime));
filter();
openLinkedEndpoint();
</script></body></html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--json')) throw new Error('Dùng: pnpm api:explorer [--json]');
  const reportPath = process.env.SIRES_API_RUNTIME_REPORT;
  const report = reportPath ? JSON.parse(readFileSync(resolve(reportPath), 'utf8')) : undefined;
  const inventory = applyRuntimeReport(buildInventory(), report);
  if (args.includes('--json')) console.log(JSON.stringify(inventory, null, 2));
  else {
    const output = resolve(ROOT, 'dist/api-explorer');
    mkdirSync(output, { recursive: true });
    const evidence = new Set([...inventory.review.evidence, ...inventory.endpoints.flatMap((row) => row.evidence)]);
    for (const file of evidence) {
      const destination = resolve(output, 'evidence', file);
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(resolve(ROOT, file), destination);
    }
    writeFileSync(resolve(output, 'index.html'), renderHtml(inventory));
    copyFileSync(resolve(ROOT, 'docs/api-design/dist/openapi.bundled.yaml'), resolve(output, 'openapi.yaml'));
    writeFileSync(resolve(output, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
    console.log(`API Explorer: ${resolve(output, 'index.html')}\n${JSON.stringify(inventory.counts)}`);
  }
}
