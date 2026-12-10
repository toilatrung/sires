# PID-00048 — Triển khai

- **Ticket:** [PID-00048](../../../docs/tickets/issues/PID-00048/index.html) · **Báo cáo:** [report.md](report.md)
- **Cập nhật:** 10/12/2026

## 1. Luồng đã triển khai

- FastAPI gắn hai route nội bộ vào ứng dụng agent-core. `POST /internal/provider-connections/test` chỉ nhận caller Identity có `accountId`. Agent-core ký token đích Identity với cùng tài khoản, đọc envelope theo `connectionId`, kiểm phạm vi và giải mã theo định dạng KEK cục bộ của PH-02.
- Module provider gọi thao tác liệt kê model qua HTTPS với thời hạn chung 10 giây. Phản hồi chuẩn hoá danh sách model, thời gian kiểm và mã lỗi. Sai key trả `Invalid/auth_failed`. Khi timeout, agent-core trả `Untested/timeout`. Identity trả 503 và giữ nguyên dữ liệu kiểm tra đã lưu.
- `GET /internal/agents` cho phép Identity, gateway và orchestration. Phản hồi có chín định nghĩa, gồm một Analysis Agent với A/B và quyền ghi `deliberation_entry`.
- Module `apps/identity/src/providers/` thuộc lát PH-02 của PID-00042. Đọc envelope theo cả account và connection ID bằng quyền hệ thống. API kiểm tra ghi kết quả qua giao dịch có RLS với phiên bản hàng đã đọc trước khi gọi agent-core. Khi đổi trạng thái, ghi sự kiện outbox cùng giao dịch.

## 2. Hàm, thuật toán, class ảnh hưởng cao

| Thành phần | File | Bất biến và cách kiểm |
| --- | --- | --- |
| `_identity_envelope`, `_decrypt_key` | `apps/agent-core/src/agent_core/gateway/routes.py` | Token đầu ra giữ phạm vi tài khoản. AAD và connection ID phải khớp. Lỗi không trả nội dung envelope hoặc key. Test kiểm caller thật, stub Identity, key sai và sai tài khoản. |
| `public_address`, `list_models` | `apps/agent-core/src/agent_core/gateway/provider.py` | Kiểm kết quả DNS trước khi gửi header xác thực. Kết nối TCP tới địa chỉ đã kiểm và dùng tên host ban đầu cho TLS. Không theo redirect. Test kiểm đích bị chặn, phân trang và chuyển hướng. |
| `agent_registry` | `apps/agent-core/src/agent_core/gateway/registry.py` | Cùng hợp đồng enum, trường bắt buộc và quy tắc hai instance A/B. Test đối chiếu OpenAPI của repo và caller allowlist. |

## 3. Quyết định kỹ thuật trong phạm vi

- Dùng HTTPX cho thao tác danh mục model và dùng AES-GCM theo định dạng KEK cục bộ Identity đã có. Hai gói đã có trong lockfile, nay khai báo trực tiếp trong service.
- Giữ metadata tùy chọn khi provider cung cấp dữ liệu rõ ràng. Giới hạn input token của Claude và Gemini được trả dưới dạng `contextWindow`. Các cờ đã biết được ánh xạ sang enum PC-09 E2. [Claude Models API](https://platform.claude.com/docs/en/api/models/list) · [Gemini Models API](https://ai.google.dev/api/models)
- Bộ kiểm thử đi qua FastAPI với token có chữ ký. Stub chỉ thay hai HTTP transport và kết quả phân giải tên trong test.

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
