# PID-00052 — Triển khai

## 1. Luồng đã triển khai

- `EvidenceController` phục vụ Gateway, dùng `ServiceAuthGuard` và đưa tài khoản từ service token vào giao dịch RLS.
- `EvidenceBatchController` nhận lô ghi evidence từ Orchestration và yêu cầu `Idempotency-Key`.
- `SearchController` nhận yêu cầu Gateway ở `GET /internal/search`. `searchResearch` tìm tiêu đề artifact bằng `plainto_tsquery` và `ts_rank` trên cấu hình `app.sires_simple`.
- `EvidenceMessaging` nối các handler bản sao vào inbox và khởi động outbox relay khi có `RABBITMQ_URL`.

## 2. Hàm, thuật toán, class ảnh hưởng cao

- `EvidenceService` lọc danh sách theo project, nguồn, task và trạng thái. Cursor dùng UUID theo thứ tự giảm dần. Truy xuất Knowledge có `topK` mặc định 8 và được lọc lại theo scope Trusted/Active trước khi trả hoặc lưu.
- `changeStatus` kiểm trạng thái project, khóa evidence, áp dụng `evidenceMachine` và ghi sự kiện trong cùng giao dịch. Loại evidence đánh dấu claim cần rà soát. Khôi phục vẫn giữ yêu cầu rà soát của claim.
- `researchReplicaHandler` dùng `applyReplica` cho bản sao và bỏ sự kiện cũ. Thu hồi hoặc xóa reference đưa evidence Active sang Stale, cập nhật claim và ghi sự kiện qua outbox.
- `EvidenceBatch` lọc reference theo phạm vi, lấy chunk và xác minh quote theo lô. Quote nguyên văn, provenance và kết quả idempotency được ghi trong cùng giao dịch.
- `EvidenceContext` đọc evidence, claim và artifact version theo phạm vi project. Hai lời gọi Knowledge và Library trả ngữ cảnh và metadata tùy theo dữ liệu có sẵn.

## 3. Quyết định kỹ thuật

- Advisory lock theo project và reference đồng bộ thao tác ghi với cập nhật bản sao tương ứng. Các khóa reference được lấy theo thứ tự cố định khi một giao dịch xử lý nhiều reference.
- S07 và S08 dùng helper code point từ PID-00163. Offset lưu theo trang và khoảng `[start, end)`. S07 trừ offset đầu chunk trước khi cắt. S08 dùng khớp nguyên văn duy nhất cho evidence cũ thiếu cả hai offset.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
