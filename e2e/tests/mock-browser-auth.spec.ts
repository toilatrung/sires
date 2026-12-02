// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { expect, test } from '@playwright/test';

test.skip(process.env['SIRES_BROWSER_MOCK_E2E'] !== '1', 'Chỉ chạy với web dev:mock cục bộ.');

test('xác nhận tài khoản mẫu, mở hồ sơ, khôi phục phiên và đăng xuất', async ({ page }, info) => {
  const vi = info.project.name === 'vi';
  const width = vi ? 1440 : 390;
  await page.setViewportSize({ width, height: vi ? 900 : 844 });
  await page.goto('/settings/profile');
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fsettings%2Fprofile$/);
  const signIn = page.getByRole('button', { name: vi ? 'Đăng nhập bằng eTroyOne' : 'Sign in with eTroyOne' });
  await expect(signIn).toBeVisible();
  await expect(page.locator('.sires-signin__card')).toHaveCSS('padding', '40px 36px');
  await expect(page.locator('input')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath(`sign-in-${width}.png`) });

  await signIn.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: vi ? 'Xác thực eTroyOne mock' : 'eTroyOne mock sign-in' });
  const cancel = dialog.getByRole('button', { name: vi ? 'Quay lại' : 'Go back' });
  const confirm = dialog.getByRole('button', { name: vi ? 'Dùng tài khoản mẫu' : 'Use sample account' });
  await expect(dialog).toHaveCSS('padding', '24px');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await page.screenshot({ path: info.outputPath(`popup-${width}.png`), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(signIn).toBeFocused();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);

  await signIn.click();
  await cancel.click();
  await expect(dialog).toBeHidden();
  await signIn.click();
  await confirm.click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
  const account = page.getByRole('button', { name: /(?:Tài khoản|Account): Nguyễn Thị Minh Anh/ });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
  if (!vi) await page.getByRole('button', { name: /^(Mở menu|Open menu)$/ }).click();
  await expect(account).toBeVisible();
  await account.click();
  if (!vi) {
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const layout = await menu.boundingBox();
    expect(layout?.x).toBeGreaterThanOrEqual(0);
    expect(layout && layout.x + layout.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath('account-menu-390.png'), animations: 'disabled' });
  }
  await page.getByRole('menuitem', { name: /^(Đăng xuất|Sign out)$/ }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/settings/profile');
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fsettings%2Fprofile$/);
});

test('hiện lỗi đăng nhập, đổi ngôn ngữ và đăng nhập lại sau khi phiên hết hạn', async ({ page }, info) => {
  const vi = info.project.name === 'vi';
  await page.setViewportSize({ width: vi ? 1440 : 390, height: vi ? 900 : 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/sign-in?error=oidc_unavailable');
  await expect(page.getByRole('alert')).toContainText('oidc_unavailable');
  await page.getByRole('button', { name: vi ? 'EN' : 'VI', exact: true }).click();
  await expect(page.getByRole('heading', { name: vi ? 'Sign in to SIRes' : 'Đăng nhập vào SIRes' })).toBeVisible();
  await page.getByRole('button', { name: vi ? 'Sign in with eTroyOne' : 'Đăng nhập bằng eTroyOne' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCSS('--sires-dialog-from', 'none');
  await dialog.getByRole('button', { name: vi ? 'Use sample account' : 'Dùng tài khoản mẫu' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  if (!vi) await page.getByRole('button', { name: /^(Mở menu|Open menu)$/ }).click();
  const account = page.getByRole('button', { name: /(?:Tài khoản|Account): Nguyễn Thị Minh Anh/ });
  await expect(account).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('sires.mock.expiresAt', '1'));
  await account.click();
  await page.getByRole('menuitem', { name: /^(Hồ sơ|Profile)$/ }).click();
  await expect(page).toHaveURL(/reason=session-expired/);
  await expect(page.getByRole('status')).toContainText(/hết hạn|expired/i);
  await page.getByRole('button', { name: /^(Đăng nhập bằng eTroyOne|Sign in with eTroyOne)$/ }).click();
  await dialog.getByRole('button', { name: /^(Dùng tài khoản mẫu|Use sample account)$/ }).click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
});

test('mã lỗi dài nằm trong khung thông báo trên điện thoại', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const code = 'x'.repeat(64);
  await page.goto(`/sign-in?error=${code}`);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText(code);
  const codeLine = alert.locator('span').filter({ has: page.getByText(code, { exact: true }) });
  await expect.poll(() => codeLine.evaluate((line) => line.scrollWidth - line.clientWidth)).toBe(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
