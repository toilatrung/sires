# PID-00053 — Báo cáo thực thi

**Trạng thái:** Xong — chờ QC

- **Nhánh:** `manuscript/pid-00053-revisions`
- **Cập nhật:** 08/12/2026
- **Ticket:** [PID-00053](../../../docs/tickets/issues/PID-00053/index.html)
- **Triển khai:** [implement.md](implement.md) · **Self-QC:** [self-qc.md](self-qc.md)

## 1. Tóm tắt

Slice 10/10 xong. Ba AC của ticket đạt. Chín AC yêu cầu liên quan đạt phần thuộc luồng. S10 kiểm với stub research theo PC-09 B4.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái |
| --- | --- | --- |
| S01 | Migration, schema và database | Xong |
| S02 | Consumer vòng đời và relay | Xong |
| S03 | Kho blob | Xong |
| S04 | Khởi tạo template | Xong |
| S05 | Commit và lịch sử | Xong |
| S06 | Đọc file | Xong |
| S07 | Cấu hình build | Xong |
| S08 | Context bundle | Xong |
| S09 | Revision từ Task Manual | Xong |
| S10 | Đọc upload qua research | Xong với stub |

## 3. Kết quả

Manuscript có 10 operation theo hợp đồng. PostgreSQL, MinIO và RabbitMQ được kiểm bằng Testcontainers. Lượt ngày 06/12 đạt 42 test của Manuscript và `nx affected` đạt trên 21 project. Fastify đọc được merge patch. Sau QC ngày 07/12, giới hạn dung lượng áp cho từng file theo H9: lô nhiều file dưới ngưỡng vào tới handler, một file vượt thì cả lần gửi trả 413 và không ghi gì. Lượt ngày 08/12 đạt 44 test của Manuscript.

## 4. Việc còn lại

Kiểm hội tụ của S10 khi PID-00106 cung cấp endpoint research thật. Chạy compile mẫu Default thuộc PID-00108.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- DDL và mục database 8.4 cập nhật theo H6 và PC-09 B3, cùng hai migration tiến. `pnpm-lock.yaml` có thay đổi cho MinIO từ catalog.
- Bucket và cấu hình compose cục bộ thuộc luồng infra theo H13.
- Hợp đồng không giới hạn số file hay tổng dung lượng của một lần gửi. Mã chỉ còn trần kỹ thuật 536.870.888 byte cho thân JSON, vì bộ đọc JSON giữ cả thân trong một chuỗi. Với giới hạn 50 MiB mỗi file (H13), lô từ 11 file 50 MiB trở lên sẽ chạm trần này và nhận 413; nội dung có nhiều ký tự phải escape thì chạm sớm hơn. Nếu cần giới hạn lô theo số file hay tổng byte, PO chốt và cập nhật hợp đồng.
- Self-QC và chi tiết triển khai đi cùng mã của ticket.

## Lần 5 — 08/12/2026

Đã xử lý hai phát hiện QC độc lập của PR #182 trên S02 và S08.

- G1: Context bundle kiểm Agent Run thuộc đúng project và quyền đọc `manuscript_file`. Khi từ chối, service ghi Audit Event trong tài khoản gọi và trả `404 not_found`.
- G2: Consumer cập nhật `deleted_at` đầy đủ theo version mới nhất. Bản sao giữ đúng trạng thái Archived khi sự kiện khôi phục có version thấp hơn đến sau.
- Suite Manuscript đạt 45/45 test. Lint, typecheck và build đạt. Chi tiết kiểm hồi quy ở [Self-QC Lần 5](self-qc.md#lần-5--08122026).

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
