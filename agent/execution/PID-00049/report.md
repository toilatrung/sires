# PID-00049 — Báo cáo thực thi

**Trạng thái:** Đang làm

- **Ticket:** [PID-00049](../../../docs/tickets/issues/PID-00049/index.html) · **Luồng:** `planning` · **Giai đoạn:** PH-02
- **Nhánh:** `planning/pid-00049-plan-versions` (chưa push) · **PR:** chưa mở
- **Cập nhật:** 07/12/2026
- **Triển khai:** `implement.md` (viết sau khi làm) · **Self-QC:** `self-qc.md` (viết sau khi làm)

Lần chạy sau cập nhật trạng thái ở trên và thêm mục `Lần N — dd/mm/yyyy` ở cuối file, không ghi đè.

## 1. Tóm tắt

- Slice: 0/8 xong. Bị chặn: phần `updatePlanVersionDraft` của S03 (DDL không cho thay nội dung Draft, mục 6).
- AC: chưa kiểm. Edge case: chưa kiểm.
- Yêu cầu thêm: 0.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái | File tạo / sửa |
| --- | --- | --- | --- |
| S01 | Khung module plans, consumer `project.lifecycle_changed`, Research Plan khi created, README | Đang làm | |
| S02 | Kiểm khi lưu, kiểm khi trình duyệt (chu trình), phân loại MC, diff — hàm thuần | Chưa làm | |
| S03 | Đọc Plan; tạo, sửa (If-Match), hủy Draft; Task Draft T-NNN, T-17; stub workspace | Chưa làm; phần sửa Draft: Chặn — thiếu quyền trong DDL (mục 6) | |
| S04 | Trình duyệt, duyệt (gồm duyệt nhanh), từ chối, rút lại; đổi định nghĩa Task, T-18; Audit Event, outbox | Chưa làm | |
| S05 | `diffPlanVersion` | Chưa làm | |
| S06 | `requestPlanProposal`, `plan.generation_requested` | Chưa làm | |
| S07 | `getPlanBaselineInternal`; `createPlanVersionFromAgent` | Chưa làm | |
| S08 | Contract test, test rollback, test luồng, README | Chưa làm | |

## 3. Kết quả

Chưa có.

## 4. Việc còn lại

- Mọi slice ở mục 2. Phần sửa Draft của S03 chờ PO quyết mục 6 “Còn mở” 1.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- **Đề xuất cho PO:** xem “Còn mở” 1.
- **Yêu cầu hợp đồng:** không có.
- **Còn mở:**
  1. **DDL không cho thay nội dung một Draft (chặn `updatePlanVersionDraft`, S03 bước 4).**
     - Hồ sơ: S03 bước 4 “Thay nội dung theo body”, “Task từng thuộc baseline chỉ mất định nghĩa trong Draft”; spec 4.1 “Không có bảng mới, không đổi cột”, migration mới chỉ thêm dòng `app.state_transition`.
     - DDL (`docs/database/ddl/planning.sql`): `task_definition` bất biến (trigger `task_definition_immutable`, `REVOKE UPDATE` với `_app`, `_system`) và có `UNIQUE (task_id, plan_version_id)`; `grant_standard('planning', ARRAY['task_dependency','task_input_ref'])` chỉ cho `_app` DELETE hai bảng đó, `_system` cũng không có DELETE trên `task_definition`, `phase`. Test đã có `src/db/ddl-behaviour.spec.ts` (bất biến và quyền, EC21 của PID-00023) khẳng định DELETE `task_definition`, `phase` bằng `_app` trả `42501`.
     - Hệ quả: không sửa được định nghĩa của Task đã có trong Draft, không bỏ được Task hay Phase khỏi Draft.
     - Vướng kèm theo khi bỏ Task mới (T-17): `task.current_definition_id` NOT NULL trỏ định nghĩa trong Draft, định nghĩa đó lại trỏ Phase, nên xóa cả định nghĩa và Phase vi phạm khóa ngoại.
     - Phương án A (đề xuất): một migration mới và sửa `planning.sql` tương ứng: cấp DELETE trên `task_definition`, `phase` cho `_app`; trigger BEFORE DELETE chỉ cho `_app` xóa khi Plan Version còn Draft và chưa hủy; `current_definition_id` được rỗng khi và chỉ khi Task đã T-17 (CHECK với `deleted_at`).
     - Phương án B: không xóa hàng, thêm cột đánh dấu định nghĩa, Phase đã bị thay trong Draft và đổi các UNIQUE thành partial; giữ được lịch sử sửa nháp nhưng đổi nhiều ràng buộc và khóa ngoại hơn.
     - Cả hai đổi DDL ngoài phạm vi hồ sơ nên Dev không tự làm.
- **Bước tiếp theo:** Dev làm S01, S02, rồi phần không cần sửa Draft của S03 và các slice sau.
- **Tài liệu đi kèm:** không có.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
