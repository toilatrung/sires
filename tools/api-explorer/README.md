# API Explorer

Trang tĩnh liệt kê mọi endpoint của SIRes và cho biết endpoint đang ở mức nào: **API thật · hạ tầng** (handler `/health`), **Mock** (MSW của web, OIDC mock PID-00160), **Chỉ có đặc tả** (có trong OpenAPI, chưa thấy handler), **Chưa xác minh** (có handler trong `apps/<service>/src`, chưa kiểm phụ thuộc và dữ liệu). Package `@sires/api-explorer`, đặt ở `tools/` vì là công cụ cho máy Dev, không thuộc service nào và không triển khai.

Nguồn: `docs/api-design/openapi.yaml` và `docs/api-design/internal/*.yaml`, mã nguồn `apps/*/src` (bỏ file test), `mocks.config.json` của từng khu vực web, registry route của `infra/local/oidc-mock`. Danh mục chỉ đọc checkout, không gọi mạng; tìm thấy handler không chứng minh endpoint chạy đúng hợp đồng.

Explorer dò khai báo route tĩnh theo từng HTTP method và mẫu đường dẫn. Route dựng động có thể cần kiểm tra qua runtime.

## Chạy

```powershell
pnpm api:explorer:serve
```

Sinh lại `tools/api-explorer/dist/` (`index.html`, `inventory.json`, `openapi.yaml`, bản sao file bằng chứng trong `evidence/`) rồi mở http://127.0.0.1:5181 (đổi cổng bằng `API_EXPLORER_PORT`). Chỉ sinh: `pnpm api:explorer`; in danh mục JSON: `pnpm api:explorer --json`. Test: `pnpm nx run @sires/api-explorer:test`.

Trang có bộ lọc theo trạng thái, phạm vi (gateway công khai, service nội bộ, mock trình duyệt, OIDC mock, hạ tầng), method và nhóm API. Một operation có thể có hai dòng: dòng hợp đồng của gateway và dòng mock MSW của web.

## Đối chiếu Mock với gateway

`pnpm api:compare <cases.json> <report.json>` mở web `dev:mock` bằng Chromium của Playwright (hoặc kênh trong `SIRES_COMPARE_BROWSER`, ví dụ `msedge`), gọi từng ca GET qua MSW rồi qua gateway local, so HTTP status và các trường JSON đã khai báo. Cả hai origin phải là loopback và khác nhau. Cookie thử cho gateway đặt qua `SIRES_GATEWAY_TEST_COOKIE`. Mã thoát 1 khi có ca lệch hoặc bị chặn.

Lệnh kiểm tra phiên demo và đăng nhập qua giao diện web mock nếu cần.

```json
{
  "mockOrigin": "http://localhost:5173",
  "gatewayOrigin": "http://localhost:3000",
  "environment": "local",
  "deployment": "gateway-build-sha",
  "mockRevision": "mock-build-sha",
  "cases": [
    {
      "name": "Danh sách dự án",
      "operationId": "listProjects",
      "path": "/api/v1/projects",
      "captureResponse": true,
      "checks": [{ "pointer": "/items", "mode": "type" }]
    }
  ]
}
```

`mode: "type"` so kiểu, `"value"` so giá trị ổn định; mỗi trường phải có trong phản hồi Mock của ca. `captureResponse: true` lưu JSON của gateway vào báo cáo để xem ở thẻ **Phản hồi Backend thật**: chỉ dùng với dữ liệu thử đã bỏ thông tin nhạy cảm, vì nội dung đi nguyên vào HTML và `inventory.json`.

Nạp báo cáo vào Explorer: đặt `SIRES_API_RUNTIME_REPORT` trỏ tới file báo cáo rồi chạy lại `pnpm api:explorer`. Báo cáo gồm `environment`, `deployment`, `mockRevision`, `checkedAt` và `endpoints`; mỗi endpoint có `operationId`, `source: "real-gateway"` và `cases` (mỗi ca có `name`, `assertions` với `field`, `mock`, `actual`, `match`).

## Hướng phát triển

Proxy dev quản lý API giữa web và gateway (chọn từng endpoint đi backend hay trả mock) dự kiến đặt trong package này; PO ghi vào backlog ngày 08/12/2026, chưa cấp PID.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../LICENSES.md).
