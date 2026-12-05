// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { expect, test, type Page } from '@playwright/test';

const origin = 'http://localhost:5173';
const firstAccount = 'researcher-a@sires.test';
const secondAccount = 'researcher-b@sires.test';
const manual = process.env['SIRES_MOCK_MANUAL_E2E'] === '1';

test.skip(process.env['SIRES_MOCK_E2E'] !== '1', 'Chạy pnpm dev:mock và đặt SIRES_MOCK_E2E=1.');
test.use({ baseURL: origin });

async function login(page: Page, email: string) {
  await page.getByRole('button', { name: /Đăng nhập bằng eTroyOne|Sign in with eTroyOne/ }).click();
  if (manual) {
    await expect(page).toHaveURL(/^http:\/\/localhost:9400\/interaction\//);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu').fill('sires-local');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  }
  await expect(page).toHaveURL(origin + '/settings/profile');
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

test('uses the local provider and PostgreSQL, restores the session and signs out', async ({ page, context }) => {
  await page.goto('/settings/profile');
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  await expect(page.getByText(/Chế độ Mock|Mock mode/)).toBeVisible();
  await login(page, firstAccount);
  const session = await context.request.get('/api/v1/auth/session');
  expect(session.status()).toBe(200);
  expect(session.headers()['x-sires-api-source']).toBe('mock');
  expect(session.headers()['x-sires-data-store']).toBe('postgresql');
  expect(session.headers()['x-sires-auth-provider']).toBe('eTroyOne Mock');
  expect(Object.keys(await session.json()).sort()).toEqual(['accountId', 'csrfToken', 'expiresAt']);
  expect((await context.cookies()).find((cookie) => cookie.name === 'sires_session')?.httpOnly).toBe(true);
  expect((await context.request.post('/api/v1/auth/logout', { headers: { Origin: origin } })).status()).toBe(403);

  await page.reload();
  await expect(page.getByText(firstAccount, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Nguyễn Thị An/ }).click();
  await page.getByRole('menuitem', { name: /Đăng xuất|Sign out/ }).click();
  await expect(page.getByRole('heading', { name: /Đăng nhập vào SIRes|Sign in to SIRes/ })).toBeVisible();
  expect((await context.request.get('/api/v1/me')).status()).toBe(401);
});

test('returns distinct PostgreSQL accounts for the two seed identities', async ({ browser, page }) => {
  test.skip(!manual, 'Chạy pnpm dev:mock --manual-login và đặt SIRES_MOCK_MANUAL_E2E=1.');
  await page.goto('/settings/profile');
  await login(page, firstAccount);
  const accountA = await (await page.request.get('/api/v1/me')).json();

  const other = await browser.newContext({ baseURL: origin });
  try {
    const secondPage = await other.newPage();
    await secondPage.goto('/settings/profile');
    await login(secondPage, secondAccount);
    const accountB = await (await other.request.get('/api/v1/me')).json();
    expect(accountA.authIdentity.subject).toBe('sires-mock-a');
    expect(accountB.authIdentity.subject).toBe('sires-mock-b');
    expect(accountA.id).not.toBe(accountB.id);
  } finally {
    await other.close();
  }
});

test('returns to sign-in when the session cookie expires', async ({ page, context }) => {
  await page.goto('/settings/profile');
  await login(page, firstAccount);
  await context.clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect((await page.request.get('/api/v1/auth/session')).status()).toBe(401);
});
