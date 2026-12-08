# PID-00045 — Triển khai

- **Ticket:** [PID-00045](../../../docs/tickets/issues/PID-00045/index.html) · **Báo cáo:** [report.md](report.md)
- **Cập nhật:** 08/12/2026

Đường dẫn dưới đây tính từ `apps/audit/src/`.

## 1. Luồng đã triển khai

**Nhận.** Service nguồn phát `audit.recorded`; audit lưu mỗi `id` một dòng, không sửa, không xóa.

1. `AuditConsumerLifecycle` tạo consumer khi Nest dựng module, gọi `start()` mà không chờ broker, `stop()` trước khi pool database đóng — `events/events.module.ts:17`.
2. `EventConsumer` của platform đọc queue `audit.events` (chỉ bind `audit.recorded`), kiểm vỏ, mở giao dịch `_system`, ghi `app.inbox` — `events/audit-recorded.consumer.ts:25`.
3. `toAuditEventRow` kiểm `data` theo `AuditEvent`, so `id`, `accountId`, `projectId` với vỏ, bỏ `category` và trường lạ, cắt `summary` — `events/audit-recorded.ts:51`.
4. `INSERT … ON CONFLICT (id) DO NOTHING`, `source_service` = `producer` của vỏ — `events/audit-recorded.consumer.ts:11`.

**Đọc.** Gateway gọi `GET /projects/{projectId}/audit-events` hoặc `GET /me/audit-events`.

1. `ServiceAuthGuard` với `InternalCallers('gateway')`; tài khoản lấy từ token — `events/audit-events.controller.ts:27`.
2. Tham số qua `ZodProblemValidationPipe`; sai thì 400 `validation_failed` — `events/audit-events.query.ts:44`.
3. `AuditEventsService.list` đọc qua `AuditDatabase.forAccount` (vai trò `_app`, RLS), lấy `limit + 1` dòng — `events/audit-events.service.ts:48`.
4. Trả `{items, nextCursor}`, chỉ trường của hợp đồng. PUT, PATCH, POST, DELETE trả 405 — `events/audit-events.controller.ts:61`.

**Schema.** `migrations/0001_audit_event_provider_model.sql` thêm `provider`, `model` và CHECK cùng có hoặc cùng NULL (DBQ-21); DDL tham chiếu và database 9.1 sửa cùng nhánh.

## 2. Hàm, thuật toán, class ảnh hưởng cao

| Thành phần | Loại | Vị trí | Làm gì | Vì sao ảnh hưởng cao | Giữ bất biến gì | Test |
| --- | --- | --- | --- | --- | --- | --- |
| `toAuditEventRow` | hàm | `events/audit-recorded.ts:51` | Kiểm và đổi sự kiện thành dòng | Điểm nối với mọi service nguồn | Có actor hợp lệ; khớp vỏ; không lưu trường lạ | `events.spec.ts › nhận › thiếu actor không lưu…`, `› dữ liệu không khớp vỏ`, `› bỏ category…` |
| `auditRecordedHandler` | handler | `events/audit-recorded.consumer.ts:11` | Ghi trong giao dịch inbox | Ghi dữ liệu không sửa được | Một dòng mỗi `id`; lỗi ra log không mang payload | `› trùng id chỉ một dòng`, `› không log payload` |
| `AuditEventsService.list` | hàm | `events/audit-events.service.ts:48` | Truy vấn hai operation | Cách ly tài khoản, project | RLS và điều kiện `account_id`; `/me` chỉ `project_id IS NULL` | `› api › cách ly tài khoản`, `› /me chỉ cấp tài khoản`, `› phân trang ổn định` |
| `categoryExpression` | hàm | `events/audit-category.ts:45` | Bảng nhóm → một biểu thức SQL | Bộ lọc của Activity and History | Trả và lọc cùng kết quả; mỗi sự kiện nhiều nhất một nhóm | `› category ›` (5 ca) |

### Thuật toán: phân trang

- **Vào, ra:** `cursor` là base64url của `[at, id]` mục cuối trang trước; ra trang kế và `nextCursor`, `null` ở trang cuối.
- **Các bước:** sắp `at` giảm, `id` giảm; lọc `(at, id) < (cursor.at, cursor.id)`; lấy dư một dòng để biết còn trang.
- **Chi phí:** theo `account_id`, `at` có index của DDL. Lọc `category` là điều kiện tính trên từng dòng, không có index riêng.
- **Trường hợp biên:** nhiều mục cùng `at`; `at` khác nhau dưới mili giây, nên cursor giữ micro giây (EC17).

### Thuật toán: `category`

`CASE` xét `apr` trước, rồi mục `action` có loại actor, rồi mục `action` chung; không khớp thì NULL và bỏ trường. Tính khi đọc nên sửa bảng áp cho cả sự kiện cũ (EC25).

**Bảng thật** (`events/audit-category.ts:29`):

| Khóa | Loại actor | Nhóm | Dòng của OQ-124 làm căn cứ | Nguồn tên |
| --- | --- | --- | --- | --- |
| `apr` APR-01–APR-09 | mọi loại | `approval` | "action gắn APR-01–APR-09" | PRD 3.3 |
| `evidence.cross_account_denied` | `agent` | `agent_event` | "hành động agent bị từ chối" | PID-00052 S02, S07 |

## 3. Quyết định kỹ thuật trong phạm vi

- Chia file trong `events/`: `audit-recorded*` (nhận), `audit-events.*` (đọc), `audit-category` (nhóm), `events.testkit` (test).
- `RABBITMQ_QUEUE_ARGUMENTS` (object JSON, tùy chọn) là nguồn của `queueArguments` mà S01 yêu cầu lấy từ cấu hình.
- `actorRefSchema` không có trong index của platform, nên lấy qua `eventEnvelopeSchema.shape.actor`, cùng một schema.
- Lỗi database trong handler được thay bằng lỗi chỉ có SQLSTATE: thông báo của Drizzle mang tham số câu lệnh và platform ghi lỗi của handler ra log.
- Tham số controller khai bằng type, pipe nêu DTO rõ: nếu khai bằng lớp DTO, bản build kiểm lần hai trên giá trị đã đổi.
- `at` lưu dạng UTC, cắt ở micro giây, dùng chung hàm đổi với `from`, `to`, `cursor` (`instant`), nên mọi dòng đã lưu đều phân trang được.
- `from`, `to` đổi sang UTC trước khi vào SQL, vì PostgreSQL không nhận độ lệch múi giờ từ 16 giờ trở lên mà date-time cho phép.
- Giá trị hợp đồng cho phép mà PostgreSQL không lưu được (U+0000, `objectVersion` quá int32, `at` có độ lệch từ 16 giờ hay năm ngoài 0001–9999 sau khi đổi sang UTC, surrogate lẻ trong `actor.component`) bị từ chối ở schema: log nêu tên trường thay vì chỉ SQLSTATE.
- `ignoreBody` (`events/events.module.ts:40`) bỏ header mô tả body trên hai đường dẫn: không operation nào dùng body, nên method ghi luôn qua guard rồi nhận 405, không bị Fastify trả 415 hay 400 trước. Giới hạn body của Fastify không còn áp dụng ở hai đường dẫn này, nên request có body nhận `Connection: close` và phần body còn lại không được đọc.
- `provider`, `model` được lưu như nguồn gửi, kể cả khi actor không phải agent; DDL và hồ sơ chỉ ràng buộc cùng có hoặc cùng vắng.
- Thêm phụ thuộc có sẵn trong catalog: `zod`, `nestjs-zod`; `amqplib` chỉ cho test.
- `values.yaml` không đổi: biến môi trường lấy từ Secret của chart chung, chưa có tên Secret để đặt.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
