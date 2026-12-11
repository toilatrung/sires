#!/usr/bin/env node
// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Phục vụ bản API Explorer đã sinh (tools/api-explorer/dist) ở http://127.0.0.1:5181, chỉ trên loopback, chỉ GET/HEAD
// file trong dist. File bằng chứng (mã nguồn, OpenAPI) trả dạng text để xem trực tiếp trong trình duyệt.

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const HOST = '127.0.0.1';
const PORT = Number(process.env.API_EXPLORER_PORT ?? 5181);
const TYPES = { '.html': 'text/html', '.json': 'application/json' };

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', `http://${HOST}`).pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  const file = resolve(DIST, `.${pathname.endsWith('/') ? `${pathname}index.html` : pathname}`);
  if (file !== DIST && !file.startsWith(DIST + sep)) {
    res.writeHead(404).end();
    return;
  }
  let size;
  try {
    const stat = statSync(file);
    if (!stat.isFile()) throw new Error('not a file');
    size = stat.size;
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Không tìm thấy');
    return;
  }
  res.writeHead(200, {
    'content-type': `${TYPES[extname(file)] ?? 'text/plain'}; charset=utf-8`,
    'content-length': size,
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
});

server.listen(PORT, HOST, () => console.log(`API Explorer: http://${HOST}:${PORT}/`));
