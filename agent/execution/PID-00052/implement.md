# PID-00052 — Triển khai

## 1. Luồng đã triển khai

- `EvidenceController` phục vụ Gateway. `EvidenceBatchController` nhận lô từ Orchestration. Hai controller dùng `ServiceAuthGuard` và đưa tài khoản từ service token vào giao dịch RLS.
- `SearchController` nhận yêu cầu Gateway ở `GET /internal/search`. `searchResearch` tìm tiêu đề artifact bằng `plainto_tsquery` và `ts_rank` trên cấu hình `app.sires_simple`.
- `EvidenceMessaging` nối các handler bản sao vào inbox và khởi động outbox relay khi có `RABBITMQ_URL`.

## 2. Hàm, thuật toán, class ảnh hưởng cao

- `EvidenceService` lọc danh sách theo project, nguồn, task và trạng thái. Cursor dùng UUID theo thứ tự giảm dần. Truy xuất Knowledge có `topK` mặc định 8 và được lọc lại theo scope Trusted/Active trước khi trả hoặc lưu.
- `changeStatus` kiểm trạng thái project, khóa evidence, áp dụng `evidenceMachine` và ghi sự kiện trong cùng giao dịch. Loại evidence đánh dấu claim cần rà soát. Khôi phục vẫn giữ yêu cầu rà soát của claim.
- `EvidenceBatch` nhận tối đa 100 mục, dùng `runIdempotent` với đường dẫn project trong fingerprint. Kiểm tài khoản của reference qua vai trò hệ thống, sau đó kiểm Trusted và scope Active. Gọi Knowledge theo lô, giữ thứ tự và chỉ ghi trích dẫn đã xác nhận. Lỗi phản hồi Knowledge làm rollback giao dịch và idempotency key.
- `EvidenceContext` đọc evidence, claim và artifact version dưới RLS, rồi lấy chunk và reference qua API nội bộ. Mỗi phụ thuộc lỗi chỉ làm thiếu trường tương ứng.
- `researchReplicaHandler` dùng `applyReplica` cho bản sao và bỏ sự kiện cũ. Thu hồi hoặc xóa reference đưa evidence Active sang Stale, cập nhật claim và ghi sự kiện qua outbox.

## 3. Quyết định kỹ thuật

- `verifiedQuote` và `quoteContext` chuyển vị trí theo trang sang vị trí trong chunk rồi gọi hàm Unicode của PID-00163. Evidence cũ thiếu cả hai offset chỉ dò quote nguyên văn khi có đúng một kết quả.
- DDL yêu cầu mỗi provenance input có khóa `version`, còn OpenAPI cho phép bỏ trường này. Giá trị vắng được lưu bằng JSON null và bỏ khỏi response. Cột `provenance_input.input_version` tiếp tục nhận SQL NULL.
- Advisory lock theo project và reference đồng bộ thao tác ghi với cập nhật bản sao tương ứng. Các khóa reference được lấy theo thứ tự cố định khi một giao dịch xử lý nhiều reference.
- Nhánh Research tích hợp đặt trên commit contracts `d249c5a` của PID-00163. PID-00052 import qua `@sires/contracts` và có thể build từ mã nguồn trên nhánh này. Phương án S07/S08 áp dụng theo quyết định tạm trong phiên.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
