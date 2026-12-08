# web

Luồng `web` (TypeScript, React 18 + Vite). Kế hoạch: [docs/tickets 3.2](../../docs/tickets/sections/03-track-plans.html#s-3-2). Chỉ gọi `gateway` (proxy `/api`, `/auth`, `/events` khi chạy cục bộ).

## Khu vực

| Khu vực | Thư mục | Màn |
| --- | --- | --- |
| shell | `src/shell` | Khung, routing, i18n chung, token, client API, SSE |
| settings | `src/features/settings` | `/sign-in`, `/settings/profile`, `/settings/providers`, `/settings/agents`, `/settings/preferences` |
| global | `src/features/global` | `/dashboard`, `/projects`, `/pending-actions`, `/notifications` |
| library | `src/features/library` | `/discover`, `/library`, `/library/:referenceId` |
| project | `src/features/project` | `/projects/:projectId/overview`, `/projects/:projectId/chat` |
| planning | `src/features/planning` | `/tasks`, `/projects/:projectId/plan`, `/projects/:projectId/plan/versions/:versionId`, `/projects/:projectId/tasks/:taskId` |
| research | `src/features/research` | `/projects/:projectId/evidence`, `/projects/:projectId/evidence/claims/:claimId`, `/projects/:projectId/artifacts`, `/projects/:projectId/artifacts/:artifactId` |
| manuscript | `src/features/manuscript` | `/projects/:projectId/manuscript/*` |
| monitoring | `src/features/monitoring` | `/activity`, `/projects/:projectId/activity`, `/projects/:projectId/activity/workflows/:workflowId`, `/projects/:projectId/history` |

Mỗi khu vực giữ route và namespace i18n (`i18n/vi.json`, `i18n/en.json`) của mình; shell chỉ ghép qua `src/shell/features.ts` (quy tắc 1.4.9, [docs/tickets 1.5](../../docs/tickets/sections/01-tracks-and-boundaries.html#s-1-5)). Thiết kế theo `docs/ui-design/design.md`; dựng bằng skill `sires-ui-executor`, rà bằng `sires-ui-review`. Màn của các khu vực hiện là placeholder trong khung shell.

Khu vực dùng shell (route, i18n, client API, SSE, kho nháp, trạng thái dùng chung, thẻ prompt) theo [src/shell/README.md](src/shell/README.md).

**Thêm route của khu vực:** khai trong `routes` của `src/features/<khu vực>/index.tsx` (đường dẫn tương đối gốc, ví dụ khu vực monitoring thêm `projects/:projectId/activity/agent-runs/:agentRunId` cho chi tiết Agent Run). Shell tự ghép route của mọi khu vực, tự đặt khung (TopBar, ProjectRail theo URL) và báo trùng đường dẫn bằng test `routes.spec.ts`. Khu vực không sửa file của shell; bảng trên chỉ là tóm tắt lúc dựng khung, không phải nơi đăng ký route và không bắt buộc cập nhật. Khu vực mới (chưa có thư mục) thêm đúng một dòng import và một phần tử vào `src/shell/features.ts`.

## Chạy

```bash
pnpm install --frozen-lockfile
pnpm --filter @sires/web dev
```

Mở http://localhost:5173 (hoặc preview `web` trong `.claude/launch.json`); `/` chuyển tới `/dashboard`. Vite chuyển `/api` tới gateway ở `SIRES_GATEWAY_URL` (mặc định `http://localhost:3000`); chưa có gateway hay mock (PID-00013) thì khung báo không kiểm được phiên. Test: `pnpm nx run @sires/web:test`.

Chạy không cần gateway, với mock theo OpenAPI công khai và dữ liệu demo (PID-00013; mặc định tắt, bản build không có mock):

```bash
pnpm --filter @sires/web dev:mock
```

Hoặc đặt `VITE_SIRES_MOCK=1` trước `dev`. Khu vực thêm mock của mình và dùng mock trong test theo [src/shell/mock/README.md](src/shell/mock/README.md).

Trong chế độ mock, bấm **Đăng nhập bằng eTroy** để vào bằng tài khoản mẫu, không qua gateway. Phiên demo lưu trong `sessionStorage` của tab: giữ khi tải lại trang, kết thúc khi đăng xuất hoặc đóng tab; chưa đăng nhập thì `getSession`, `getMe` của mock trả 401 như gateway. Reference của Research và Library dùng chung bộ dữ liệu mẫu, Manuscript trỏ tới claim, evidence có thật trong mock của Research.

Kiểm thử trình duyệt của bản demo (web `dev:mock` đang chạy ở cổng 5173):

```powershell
$env:SIRES_BROWSER_MOCK_E2E = '1'; pnpm --filter @sires/e2e e2e mock-browser-auth.spec.ts mock-merged-ui.spec.ts
```

Chạy web với gateway cục bộ, không nạp mã mock nào (mode `gateway`, cổng 5174, cùng `SIRES_GATEWAY_URL`):

```bash
pnpm --filter @sires/web dev:real
```

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../LICENSES.md).
