// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md
// Ca chromium-sandbox-probe (EC14, H10): khởi động Chromium không có --no-sandbox,
// cùng các cờ khác của render.mjs, rồi in trạng thái sandbox mà Chromium tự báo.
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire('/opt/sires/node_modules/@mermaid-js/mermaid-cli/package.json');
const puppeteer = require('puppeteer');

await fs.mkdir('/work/tmp', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium',
  headless: true,
  args: [
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--disable-component-update',
    '--no-first-run',
    '--disable-sync',
    '--no-proxy-server',
  ],
});
try {
  const page = await browser.newPage();
  await page.goto('chrome://sandbox');
  console.log(await browser.version());
  console.log(await page.evaluate(() => globalThis.document.body.innerText));
} finally {
  await browser.close();
}
