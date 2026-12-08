// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { expect, test, type Page } from '@playwright/test';

test.skip(process.env['SIRES_BROWSER_MOCK_E2E'] !== '1', 'Chỉ chạy với web dev:mock cục bộ.');
test.use({ locale: 'vi-VN', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', actionTimeout: 10000 });

const project = '/projects/1a000000-0000-4000-8000-000000000001';
const planVersion = '2b000000-0000-4000-8000-000000000004';
const workflow = '7a000000-0000-4000-8000-000000000001';

function mockResponse(page: Page, operation: string, method = 'GET') {
  return page.waitForResponse((response) =>
    response.request().method() === method && response.headers()['x-sires-mock'] === operation,
    { timeout: 10000 },
  );
}

async function signIn(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole('button', { name: 'Đăng nhập bằng eTroy' }).click();
  await expect(page).toHaveURL(new URL(path, page.url()).href);
  return page.getByRole('main');
}

test('Dashboard mở project RAG và Plan so sánh bằng dữ liệu mẫu', async ({ page }) => {
  const main = await signIn(page, '/dashboard');
  await expect(main.getByRole('heading', { name: /việc chờ bạn/ })).toBeVisible();
  await main.getByRole('link', { name: 'Ứng dụng RAG trong tổng quan tài liệu y sinh', exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`${project}/overview`));
  await expect(main.getByRole('heading', { name: 'Research context' })).toBeVisible();
  await main.getByRole('link', { name: 'Mở Plan and Tasks', exact: true }).click();
  await expect(main.getByRole('combobox', { name: 'Plan Version' })).toBeVisible();
  await main.getByRole('combobox', { name: 'Plan Version' }).selectOption(planVersion);
  await expect(main.getByText('Proposed', { exact: true }).first()).toBeVisible();
});

test('tạo project mẫu và gửi tin trong chat của project mới', async ({ page }) => {
  const main = await signIn(page, '/projects');
  await main.getByRole('button', { name: 'Tạo project', exact: true }).click();
  const form = page.getByRole('complementary', { name: 'Tạo project' });
  await form.getByLabel('Tên project').fill('Project kiểm thử Playwright');
  await form.getByLabel('Câu hỏi nghiên cứu ban đầu').fill('RAG có giảm trích dẫn sai?');
  const created = mockResponse(page, 'createProject', 'POST');
  await form.getByRole('button', { name: 'Tạo và mở chat' }).click();
  expect((await created).status()).toBe(201);
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+\/chat$/);
  const composer = main.getByLabel('Tin nhắn cho Orchestrator');
  const message = 'Bắt đầu với câu hỏi nghiên cứu của project mới.';
  await composer.fill(message);
  const sent = mockResponse(page, 'sendMessage', 'POST');
  await main.getByRole('button', { name: 'Gửi', exact: true }).click();
  expect((await sent).ok()).toBe(true);
  await expect(main.getByText(message, { exact: true })).toBeVisible();

  const projectId = new URL(page.url()).pathname.split('/')[2];
  const contextResult = await page.evaluate(async (projectId) => {
    const path = `/api/v1/projects/${projectId}`;
    const initial = await fetch(path).then((response) => response.json());
    const saved = await fetch(`${path}/context-versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ basedOnVersionId: initial.currentContextVersionId, researchQuestion: 'Câu hỏi đã cập nhật' }),
    });
    const next = await saved.json();
    const current = await fetch(path).then((response) => response.json());
    const shared = await fetch(`${path}/shared-context`).then((response) => response.json());
    return { status: saved.status, nextId: next.id, projectId: current.currentContextVersionId, sharedId: shared.researchContext?.id };
  }, projectId);
  expect(contextResult).toMatchObject({ status: 201, nextId: expect.any(String) });
  expect(contextResult.projectId).toBe(contextResult.nextId);
  expect(contextResult.sharedId).toBe(contextResult.nextId);
});

test('Pending Actions trên mobile trả lời prompt có hệ quả', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const main = await signIn(page, '/pending-actions');
  await main.getByRole('link', { name: /Chọn tiêu chí so sánh cho bảng phương pháp/ }).click();
  await expect(page).toHaveURL(/\/pending-actions\/prompts\//);
  await expect(main.getByRole('radio')).toHaveCount(3);
  await expect(main.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Xác nhận' })).toBeDisabled();
  await main.getByRole('radio', { name: /Độ chính xác trích dẫn/ }).check();
  const answered = mockResponse(page, 'answerPrompt', 'POST');
  await main.getByRole('button', { name: 'Xác nhận' }).click();
  expect((await answered).status()).toBe(200);
  await expect(main.getByText('Đã gửi câu trả lời. Workflow tiếp tục nếu đang chờ.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('Notifications đánh dấu đọc khi mở đối tượng', async ({ page }) => {
  const main = await signIn(page, '/notifications');
  const link = main.getByRole('link', { name: 'Mở Task', exact: true }).first();
  const target = await link.getAttribute('href');
  expect(target).toMatch(/\/tasks\//);
  const marked = mockResponse(page, 'markNotificationsRead', 'POST');
  await link.click();
  expect((await marked).ok()).toBe(true);
  await expect(page).toHaveURL(new URL(target!, page.url()).href);
});

test('Project Chat gửi tin tới Orchestrator mock', async ({ page }) => {
  const main = await signIn(page, project + '/chat');
  const message = 'Kiểm thử luồng chat với dữ liệu mẫu';
  await main.getByLabel('Tin nhắn cho Orchestrator').fill(message);
  const sent = mockResponse(page, 'sendMessage', 'POST');
  await main.getByRole('button', { name: 'Gửi', exact: true }).click();
  expect((await sent).ok()).toBe(true);
  await expect(main.getByText(message, { exact: true })).toBeVisible();
});

test('Discover tìm tài liệu mock và Library mở Reference', async ({ page }) => {
  const main = await signIn(page, '/discover');
  await main.getByRole('textbox', { name: 'Truy vấn', exact: true }).fill('retrieval augmented generation');
  await main.getByRole('button', { name: 'Tìm', exact: true }).click();
  await expect(main.getByRole('heading', { name: /kết quả\+? · Discovery Agent/ })).toBeVisible({ timeout: 15000 });
  await page.goto('/library');
  const reference = main.getByRole('link', { name: /Retrieval-Augmented Generation for Knowledge-Intensive/ }).first();
  await reference.click();
  await expect(page).toHaveURL(/\/library\/[\da-f-]+$/);
  await expect(main.getByRole('heading', { name: /Retrieval-Augmented Generation for Knowledge-Intensive/ })).toBeVisible();
});

test('Plan Compare yêu cầu xem giả định rồi duyệt baseline v4', async ({ page }) => {
  const main = await signIn(page, project + '/plan/versions/' + planVersion);
  const approve = main.getByRole('button', { name: 'Duyệt v4', exact: true });
  await expect(approve).toBeDisabled();
  await main.getByRole('checkbox', { name: 'Tôi đã xem các giả định này' }).check();
  await expect(approve).toBeEnabled();
  const approved = mockResponse(page, 'approvePlanVersion', 'POST');
  await approve.click();
  expect((await approved).status()).toBe(200);
  await expect(page).toHaveURL(new RegExp(`${project}/plan$`));
  await expect(main.getByRole('combobox', { name: 'Plan Version' })).toHaveValue(planVersion);
});

test('Evidence mở Claims và Evidence Inspector', async ({ page }) => {
  const main = await signIn(page, project + '/evidence');
  await main.getByRole('tab', { name: /^Claims/ }).click();
  await main.getByRole('link', { name: /Conflicting/ }).first().click();
  await expect(main.getByRole('complementary', { name: 'Evidence Inspector' })).toBeVisible();
  await expect(main.getByText('Conflicting', { exact: true }).last()).toBeVisible();
});

test('Workflow hiển thị bước và cập nhật trạng thái khi tạm dừng', async ({ page }) => {
  const main = await signIn(page, project + '/activity/workflows/' + workflow);
  await main.getByRole('link', { name: 'Danh sách bước', exact: true }).click();
  const table = main.getByRole('table', { name: 'Danh sách bước' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('row').nth(1)).toBeVisible();
  const paused = mockResponse(page, 'pauseWorkflow', 'POST');
  await main.getByRole('button', { name: 'Tạm dừng', exact: true }).click();
  expect((await paused).ok()).toBe(true);
  await expect(main.getByRole('button', { name: 'Tiếp tục', exact: true })).toBeVisible();
});

test('Manuscript mở Build log và gửi yêu cầu Build PDF của revision', async ({ page }) => {
  const main = await signIn(page, project + '/manuscript');
  await main.getByRole('tab', { name: 'Build log', exact: true }).click();
  await expect(main.getByRole('region', { name: 'Build log' })).toBeVisible();
  await expect(page.locator('.cm-editor')).toBeVisible();
  const build = mockResponse(page, 'startBuild', 'POST');
  await main.getByRole('button', { name: 'Build PDF', exact: true }).click();
  const response = await build;
  expect([200, 202]).toContain(response.status());
  expect(response.request().postDataJSON()).toHaveProperty('revisionId');
});

test('Settings Profile lưu họ tên mẫu bằng API mock', async ({ page }) => {
  const main = await signIn(page, '/settings/profile');
  const name = main.getByRole('textbox', { name: /^Họ tên hiển thị/ });
  await expect(name).toHaveValue('Nguyễn Thị Minh Anh');
  await expect(main.getByRole('textbox', { name: /^Email/ })).toHaveAttribute('readonly', '');
  await name.fill('Nguyễn Minh Anh QA');
  const saved = mockResponse(page, 'updateProfile', 'PATCH');
  await main.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await expect(main.getByText('Đã lưu.', { exact: true })).toBeVisible();
});

test('Evidence Inspector mở đúng Reference trong Library', async ({ page }, info) => {
  const evidenceId = '5a000000-0000-4000-8000-000000000101';
  const main = await signIn(page, project + '/evidence/' + evidenceId);
  const inspector = main.getByRole('complementary', { name: 'Evidence Inspector' });
  await inspector.getByRole('link', { name: /Retrieval-Augmented Generation for Knowledge-Intensive/ }).first().click();
  const reference = main.getByRole('heading', { name: /Retrieval-Augmented Generation for Knowledge-Intensive/ });
  await expect(page).toHaveURL(/\/library\/4e000000-0000-4000-8000-000000000001$/);
  await expect(reference).toBeVisible();
  await page.screenshot({ path: info.outputPath('evidence-reference-1440.png'), animations: 'disabled' });
  await page.goto(project + '/evidence/5a000000-0000-4000-8000-000000000106');
  await inspector.getByRole('link', { name: /Survey of Hallucination in Natural Language Generation/ }).first().click();
  await expect(main.getByRole('heading', { name: /Survey of Hallucination in Natural Language Generation/ })).toBeVisible();
});

test('Evidence và Library trả cùng metadata và trạng thái cho reference dùng chung', async ({ page }) => {
  const main = await signIn(page, project + '/evidence/5a000000-0000-4000-8000-000000000102');
  const referenceId = '4e000000-0000-4000-8000-000000000011';
  const references = await page.evaluate(async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`listProjectReferences: HTTP ${response.status}`);
    return response.json();
  }, '/api/v1' + project + '/references');
  const selection = (references.items as Array<{ referenceId: string; reference: Record<string, unknown> }>)
    .find((row) => row.referenceId === referenceId);
  expect(selection?.reference).toMatchObject({ id: referenceId, approvalStatus: 'Trusted', indexingStatus: 'Indexed' });

  const inspector = main.getByRole('complementary', { name: 'Evidence Inspector' });
  const response = mockResponse(page, 'getReference');
  await inspector.getByRole('link', { name: /Large Language Models Can Be Easily Distracted/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`/library/${referenceId}$`));
  expect(await (await response).json()).toMatchObject(selection!.reference);

  const revoked = await page.evaluate(async ({ project, referenceId }) => {
    const response = await fetch(`/api/v1/references/${referenceId}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ reason: 'Kiểm thử thu hồi' }),
    });
    const { items } = await fetch(`/api/v1${project}/references?status=Removed`).then((res) => res.json());
    const evidence = await fetch(`/api/v1${project}/evidence/5a000000-0000-4000-8000-000000000102`).then((res) => res.json());
    const claims = await Promise.all((evidence.linkedClaimIds as string[]).map((id) =>
      fetch(`/api/v1${project}/claims/${id}`).then((res) => res.json()),
    ));
    return { status: response.status, selection: items.find((row: { referenceId: string }) => row.referenceId === referenceId), evidence, claims };
  }, { project, referenceId });
  expect(revoked).toMatchObject({
    status: 200,
    selection: { status: 'Removed', reference: { approvalStatus: 'Revoked' } },
    evidence: { status: 'Stale', reference: { approvalStatus: 'Revoked' } },
  });
  expect(revoked.claims.length).toBeGreaterThan(0);
  for (const claim of revoked.claims) expect(claim).toMatchObject({ needsReview: true });
});
