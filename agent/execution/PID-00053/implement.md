# PID-00053 — Triển khai

- **Ticket** [PID-00053](../../../docs/tickets/issues/PID-00053/index.html)
- **Báo cáo** [report.md](report.md)
- **Cập nhật** 08/12/2026

## 1. Luồng đã triển khai

Gateway gọi các route công khai của Manuscript bằng token service. Planning gửi Task Manual qua route nội bộ. Context bundle yêu cầu token Agent Run của project đang hỏi và quyền `manuscript_file` trong `agentScope.read`. PostgreSQL áp RLS theo tài khoản của token. Nếu truy cập ngoài phạm vi, Manuscript ghi `manuscript.access_denied` vào outbox của tài khoản gọi rồi trả `404 not_found`.

Khởi tạo Default tạo 8 file, còn Blank tạo `main.tex` rỗng. Commit khóa Manuscript và dùng revision hiện hành để kiểm base. Task Manual dùng hash của từng file để quyết định add hoặc modify. Bản ghi file, revision bất biến, con trỏ hiện hành, audit và sự kiện revision được ghi trong cùng giao dịch. `Idempotency-Key` giúp trả lại revision đã lưu khi client gửi lại cùng yêu cầu.

Truy vấn lịch sử dùng cây SHA-256 của revision được yêu cầu. Đổi tên tạo dòng file mới và đánh dấu dòng cũ Deleted để giữ đúng định danh file ở hai thời điểm. PATCH cấu hình build so `If-Match` với row version trước khi ghi. Bundle dùng revision hiện hành và lọc citation key qua bản sao Reference Trusted.

Consumer vòng đời project dùng inbox và chỉ cập nhật bản sao khi version sự kiện mới hơn. Mỗi sự kiện `project.lifecycle_changed` cập nhật `deleted_at`. Sự kiện `deleted` đặt mốc xóa và các sự kiện còn lại xóa mốc đó. Khi `archived` đến trước `restored` cũ hơn, replica vẫn ở trạng thái Archived và có thể đọc. OutboxRelay chạy cùng tiến trình, dùng lease mặc định của platform và RabbitMQ theo `RABBITMQ_URL`. Nest dừng consumer và relay trước khi đóng pool.

## 2. Hàm, thuật toán, class ảnh hưởng cao

| Thành phần | Vị trí | Bất biến | Test |
| --- | --- | --- | --- |
| RevisionsController và InternalRevisionsController | [revisions.controller.ts](../../../apps/manuscript/src/revisions/revisions.controller.ts) | Đúng caller, scope, validation và ETag | revisions, context-bundle, manual-submission |
| RevisionsService | [revisions.service.ts](../../../apps/manuscript/src/revisions/revisions.service.ts) | Khóa revision hiện hành, atomic commit với audit và outbox, đọc được lịch sử | revisions, manual-submission |
| BlobStore | [blob-store.ts](../../../apps/manuscript/src/revisions/blob-store.ts) | SHA-256 trong prefix theo tài khoản. Conditional PUT ngăn ghi đè khi hai lệnh cùng ghi một hash | blob-store |
| ResearchUploads | [research-uploads.ts](../../../apps/manuscript/src/revisions/research-uploads.ts) | Đọc metadata bằng token service. Tải blob bằng URL ngắn hạn, kiểm byte và SHA-256 trước khi chép | file-upload |
| projectLifecycleHandler và ManuscriptMessaging | [project-lifecycle.consumer.ts](../../../apps/manuscript/src/revisions/project-lifecycle.consumer.ts) | Inbox xử lý bản trùng. applyReplica bỏ version cũ | project-lifecycle.consumer |

## 3. Quyết định kỹ thuật trong phạm vi

- `0002_manual_submission_source.sql` và `0003_revision_message.sql` đồng bộ với DDL tham chiếu. Migration thêm nguồn revision và trường message theo hai quyết định H6 và PC-09 B3.
- Các file `.png`, `.jpg`, `.jpeg`, `.pdf` và `.eps` dùng loại figure. File văn bản hợp lệ UTF-8 trả `text/plain`. Nội dung nhị phân trả `application/octet-stream`.
- Giới hạn dung lượng áp cho từng file (H9), không áp cho cả lô, vì hợp đồng không giới hạn số file trong một lần gửi. Hai route nhận nội dung file đặt `bodyLimit` bằng trần kỹ thuật của bộ đọc JSON (`buffer.constants.MAX_STRING_LENGTH`, 536.870.888 byte trên Node 24 64-bit) trong [manuscript-http.ts](../../../apps/manuscript/src/revisions/manuscript-http.ts). `RevisionsService.commit` đo byte UTF-8 của từng `content` trước khi ghi blob hay mở giao dịch: một file vượt thì cả lần gửi trả `413 payload_too_large` và không ghi gì. Nội dung từ `fileUploadId` được kiểm khi đọc upload và khi ghi blob.
- Kho blob dùng cấu hình S3 trong README. Blob còn lại sau rollback có khóa nội dung và được dọn trong luồng purge.
- Tên audit là `manuscript.initialized`, `manuscript.revision_created` và `manuscript.build_config_updated`. Xóa file ghi quyền APR-08.
- Stub research chạy trong [file-upload.spec.ts](../../../apps/manuscript/src/revisions/file-upload.spec.ts). Môi trường dùng `RESEARCH_INTERNAL_URL` khi cần đọc upload. Kiểm hội tụ với service thật thuộc PID-00106.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
