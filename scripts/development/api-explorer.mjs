#!/usr/bin/env node
// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { copyFileSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';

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
          summary: (operation.summary ?? '').replaceAll('eTroy OIDC', 'eTroyOne'),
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

export function renderHtml(inventory) {
  const options = Object.entries(LABELS)
    .map(([key, label]) => `<option value="${key}">${label}</option>`)
    .join('');
  const rows = inventory.endpoints
    .map(
      (row) => `<tr role="row" data-status="${row.status}" data-scope="${row.scope}">
<td role="cell"><strong class="${row.status}">${escape(LABELS[row.status])}</strong></td><td role="cell">${escape(row.service)}<br><small>${escape(row.scope)}</small></td>
<td role="cell"><code>${escape(row.method)} ${escape(row.path)}</code><br>${escape(row.summary)}<br><small>${escape(row.operationId)}</small></td>
<td role="cell">${escape(row.dataSource)}<details><summary>Bằng chứng và địa chỉ hợp đồng</summary><p>${escape(row.reason)}</p>
${row.evidence.map((file) => `<div>${evidenceLink(file)}</div>`).join('')}
<p>${row.servers.map(escape).join('<br>') || 'Địa chỉ phụ thuộc cấu hình chạy service.'}</p></details></td></tr>`,
    )
    .join('');
  return `<!doctype html>
<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SIRes · API Explorer</title>
<link rel="icon" href="data:,">
<style>
body{font:16px/1.6 system-ui,sans-serif;background:#faf8f2;color:#252b2a;margin:0;padding:32px;max-width:1600px;margin-inline:auto}
h1{margin-bottom:0}a{color:#255a89}small{color:#555}a,code,td{overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;background:white}
th,td{text-align:left;padding:16px;border-bottom:1px solid #ddd;vertical-align:top}th{background:#eeeae0}td:nth-child(3){width:33%}
.real{color:#176543}.mock{color:#865200}.contract-only{color:#555}.unverified{color:#a23535}
.status-buttons{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}
.status-buttons button{font:inherit;font-weight:600;text-align:left;background:white;border:1px solid #c9c7bf;border-radius:8px;padding:7px 12px;cursor:pointer}
.status-buttons button:hover{border-color:currentColor}
.status-buttons button[aria-pressed="true"]{outline:2px solid currentColor;outline-offset:-2px;background:#eeeae0}
.status-buttons button:focus-visible{outline:2px solid #255a89;outline-offset:2px}
.filters{display:flex;gap:16px;flex-wrap:wrap;margin:24px 0}input,select{font:inherit;padding:8px;max-width:100%;box-sizing:border-box}
label{display:flex;flex-direction:column}.table-wrap{overflow:auto}details{margin-top:10px}summary{cursor:pointer}li{margin-bottom:8px}
@media(max-width:760px){
  body{padding:16px}
  .filters label:first-child{flex-basis:100%}
  table,tbody{display:block;background:transparent}
  thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  tbody tr:not([hidden]){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px;margin-bottom:12px;padding:12px;background:white;border:1px solid #ddd;border-radius:8px}
  tbody td{padding:0;border:0}
  tbody td:nth-child(n+3){grid-column:1/-1;width:auto}
}
</style></head><body>
<h1>API Explorer</h1><p>SIRes · eTroyOne · <time>${escape(inventory.generatedAt)}</time></p><p>${escape(inventory.basis)}</p>
<div class="status-buttons" role="group" aria-label="Lọc nhanh theo trạng thái API">${Object.entries(inventory.counts)
    .map(([key, count]) => `<button type="button" class="${key}" data-filter-status="${key}" aria-pressed="false">${escape(LABELS[key])}: ${count}</button>`)
    .join('')}</div>
<details><summary>Đánh giá OIDC Mock · rà soát 27/11/2026</summary><p>${escape(inventory.review.conclusion)}</p><ul>${inventory.review.implemented.map(({ title, text }) => `<li><strong>${escape(title)}</strong> ? ${escape(text)}</li>`).join('')}</ul>
<p>${inventory.review.evidence.map(evidenceLink).join(' · ')}</p></details>
<div class="filters"><label>Tìm endpoint, service, operationId<input id="search" type="search" placeholder="/auth, /token, identity…"></label>
<label>Trạng thái<select id="status"><option value="">Tất cả</option>${options}</select></label>
<label>Phạm vi<select id="scope"><option value="">Tất cả</option>${[...new Set(inventory.endpoints.map((row) => row.scope))].map((scope) => `<option>${escape(scope)}</option>`).join('')}</select></label></div>
<p id="result" role="status" aria-live="polite"></p><div class="table-wrap"><table role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader">Trạng thái</th><th role="columnheader">Service / phạm vi</th><th role="columnheader">Endpoint</th><th role="columnheader">Nguồn dữ liệu</th></tr></thead><tbody role="rowgroup">${rows}</tbody></table></div>
<p>Địa chỉ trong OpenAPI chưa chứng minh đã deploy. Nhãn “API thật” hiện chỉ dành cho health handler đã đăng ký. Khi thêm route/dependency, cần rà lại nguồn dữ liệu; không suy ra “thật” từ HTTP 200.</p>
<footer>© 2026 eTroy · LicenseRef-eTroy-NC-1.0 · Non-commercial use only.</footer>
<script>
const search = document.getElementById('search');
const status = document.getElementById('status');
const scope = document.getElementById('scope');
const statusButtons = document.querySelectorAll('[data-filter-status]');
const rows = [...document.querySelectorAll('tbody tr')];
const result = document.getElementById('result');

function filter() {
  const query = search.value.toLocaleLowerCase('vi');
  let count = 0;
  for (const row of rows) {
    row.hidden = !(row.textContent.toLocaleLowerCase('vi').includes(query)
      && (!status.value || row.dataset.status === status.value)
      && (!scope.value || row.dataset.scope === scope.value));
    if (!row.hidden) count++;
  }
  for (const button of statusButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.filterStatus === status.value));
  }
  result.textContent = count + ' / ' + rows.length + ' endpoint';
}

for (const button of statusButtons) {
  button.addEventListener('click', () => {
    const selectedStatus = button.dataset.filterStatus;
    status.value = status.value === selectedStatus ? '' : selectedStatus;
    filter();
  });
}
for (const control of [search, status, scope]) control.addEventListener('input', filter);
filter();
</script></body></html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--json')) throw new Error('Dùng: pnpm api:explorer [--json]');
  const inventory = buildInventory();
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
    writeFileSync(resolve(output, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
    console.log(`API Explorer: ${resolve(output, 'index.html')}\n${JSON.stringify(inventory.counts)}`);
  }
}
