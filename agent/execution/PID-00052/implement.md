# PID-00052 — Triển khai

## 1. Luồng đã triển khai

- `EvidenceController` phục vụ Gateway, dùng `ServiceAuthGuard` và đưa tài khoản từ service token vào giao dịch RLS.
- `SearchController` nhận yêu cầu Gateway ở `GET /internal/search`. `searchResearch` tìm tiêu đề artifact bằng `plainto_tsquery` và `ts_rank` trên cấu hình `app.sires_simple`.
- `EvidenceMessaging` nối các handler bản sao vào inbox và khởi động outbox relay khi có `RABBITMQ_URL`.

## 2. Hàm, thuật toán, class ảnh hưởng cao

- `EvidenceService` lọc danh sách theo project, nguồn, task và trạng thái. Cursor dùng UUID theo thứ tự giảm dần. Truy xuất Knowledge có `topK` mặc định 8 và được lọc lại theo scope Trusted/Active trước khi trả hoặc lưu.
- `changeStatus` kiểm trạng thái project, khóa evidence, áp dụng `evidenceMachine` và ghi sự kiện trong cùng giao dịch. Loại evidence đánh dấu claim cần rà soát. Khôi phục vẫn giữ yêu cầu rà soát của claim.
- `researchReplicaHandler` dùng `applyReplica` cho bản sao và bỏ sự kiện cũ. Thu hồi hoặc xóa reference đưa evidence Active sang Stale, cập nhật claim và ghi sự kiện qua outbox.

## 3. Quyết định kỹ thuật

- Advisory lock theo project và reference đồng bộ thao tác ghi với cập nhật bản sao tương ứng. Các khóa reference được lấy theo thứ tự cố định khi một giao dịch xử lý nhiều reference.
- S07 và S08 chờ helper code point của PID-00163 merge theo H11. Các client Knowledge, Library và stub thuộc S03.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
