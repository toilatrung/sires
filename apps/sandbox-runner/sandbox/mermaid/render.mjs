#!/usr/bin/env node
// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { crc32 } from 'node:zlib';
import { renderMermaid } from '@mermaid-js/mermaid-cli';
import { mermaidConfig, validate } from './parse.mjs';

const puppeteer = createRequire(import.meta.resolve('@mermaid-js/mermaid-cli'))('puppeteer');
const run = promisify(execFile);
const work = '/work';
const svg = work + '/output.svg';
const pdf = work + '/output.pdf';
const png = work + '/output.png';
const requests = [];

function allowedRequest(rawUrl) {
  const url = new URL(rawUrl);
  if (url.protocol === 'data:' || url.protocol === 'about:') return true;
  if (url.protocol !== 'file:') return false;
  try {
    const path = fileURLToPath(url);
    return path.startsWith('/opt/sires/node_modules/') &&
      !path.split('/').some((part) => part === '..' || part === '.');
  } catch {
    return false;
  }
}

function addPngResolution(data) {
  // Insert pHYs immediately after IHDR. The unit is pixels per metre.
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9);
  chunk.write('pHYs', 4);
  chunk.writeUInt32BE(11811, 8);
  chunk.writeUInt32BE(11811, 12);
  chunk[16] = 1;
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 17)), 17);
  return Buffer.concat([data.subarray(0, 33), chunk, data.subarray(33)]);
}

async function render(source) {
  await fs.mkdir(work + '/tmp', { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    args: [
      ...(process.argv[2] === '--chromium-sandbox-probe' ? [] : ['--no-sandbox']),
      '--disable-dev-shm-usage',
      '--disable-background-networking',
      '--disable-component-update',
      '--no-first-run',
      '--disable-sync',
      '--no-proxy-server',
    ],
  });
  try {
    const guardedBrowser = {
      async newPage() {
        const page = await browser.newPage();
        await page.setRequestInterception(true);
        page.on('request', (request) => {
          const url = request.url();
          if (allowedRequest(url)) return request.continue();
          requests.push(url);
          return request.abort('blockedbyclient');
        });
        return page;
      },
    };

    const renderFormat = async (format, deviceScaleFactor) => {
      const { data } = await renderMermaid(guardedBrowser, source, format, {
        mermaidConfig,
        viewport: { width: 1280, height: 900, deviceScaleFactor },
        backgroundColor: 'white',
      });
      if (requests.length) throw new Error('External resource request blocked');
      return Buffer.from(data);
    };

    await fs.writeFile(svg, await renderFormat('svg', 1));
    try {
      await run('/usr/bin/rsvg-convert', ['--format=pdf', '--output=' + pdf, svg]);
      return { ok: true, format: 'pdf' };
    } catch (error) {
      console.warn('PDF conversion failed; Chromium PNG at 300 dpi: ' + error.message);
      await fs.rm(pdf, { force: true });
      await fs.writeFile(png, addPngResolution(await renderFormat('png', 300 / 96)));
      return { ok: true, format: 'png', warning: 'png_fallback' };
    }
  } finally {
    await browser.close();
  }
}

console.log('imageVersion=' + (await fs.readFile('/opt/sires/image-version', 'utf8')).trim());
for (const artifact of [svg, pdf, png]) await fs.rm(artifact, { force: true });
const source = await fs.readFile(work + '/input.mmd', 'utf8');
const parsed = await validate(source);
if (!parsed.ok) {
  console.error(JSON.stringify(parsed));
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(await render(source)));
  } catch (error) {
    for (const artifact of [svg, pdf, png]) await fs.rm(artifact, { force: true });
    console.error(JSON.stringify({
      ok: false,
      code: requests.length ? 'network_blocked' : 'render_error',
      message: error.message,
      blockedRequests: requests,
    }));
    process.exitCode = 3;
  }
}
