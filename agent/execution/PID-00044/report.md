# PID-00044 — Báo cáo thực thi

**Trạng thái:** Đang làm

- **Ticket:** [PID-00044](../../../docs/tickets/issues/PID-00044/index.html) · **Luồng:** `workspace` · **Giai đoạn:** PH-02
- **Nhánh:** `workspace/pid-00044-project-lifecycle` (từ `develop` 0ac99ed) · **PR:** chưa mở
- **Cập nhật:** 07/12/2026
- **Triển khai:** implement.md và self-qc.md ghi khi làm xong các slice

## 1. Tóm tắt

- Slice: 0/7 xong. Bị chặn: không có.
- AC: chưa kiểm.
- Yêu cầu thêm: 0.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái | File tạo / sửa |
| --- | --- | --- | --- |
| S01 | Quy tắc vòng đời, Research Context, khai báo Drizzle, cổng kiểm Workflow hoạt động | Đang làm | — |
| S02 | Tạo (nguyên tử), xem, sửa, liệt kê project | Chưa làm | — |
| S03 | Lưu trữ, mở lại, xóa mềm, khôi phục, danh sách đã xóa, hook vòng đời | Chưa làm | — |
| S04 | Research Context có phiên bản | Chưa làm | — |
| S05 | Context bundle, danh bạ project, tìm project | Chưa làm | — |
| S06 | Relay outbox, cấu hình, README, values.yaml, smoke cục bộ | Chưa làm | — |
| S07 | Bản sao trạng thái workflow; DDL tham chiếu, database 4.3, migration; chặn lưu trữ và xóa | Chưa làm | — |

## 3. Kết quả

Chưa có.

## 4. Việc còn lại

S01–S07.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- **Đề xuất cho PO:** không có.
- **Yêu cầu hợp đồng:** không có.
- **Còn mở** (không chặn slice; chỉ giữ lại đúng nhánh lỗi nêu dưới tới khi có trả lời):
  1. Thiếu `If-Match` ở `updateProject`: hồ sơ (S02, EC01) ghi `400 validation_failed`; hợp đồng (`components/responses.yaml#/PreconditionRequired`, PO 11/11/2026) ghi `428 precondition_required` cho thiếu `If-Match`, và `parseIfMatch` của `@sires/platform` trả 428. `updateProject` chưa khai cả 400 lẫn 428.
  2. Token không phải Researcher do gateway ký ở `archiveProject`, `deleteProject` (`x-apr`): hồ sơ (S03, EC11) ghi `403 caller_not_allowed`; PID-00003 H4 (PO 11/11/2026), guard `@ApprovalEndpoint` của `@sires/platform` và PID-00049 EC09 là `401 invalid_service_token`.
  3. Workflow ở Created: hồ sơ S07 tính Created là đang hoạt động, nhưng workspace chỉ nghe `workflow.status_changed`; lúc tạo, orchestration phát `workflow.created` (`x-consumers: [planning]`). Workflow vừa tạo chưa chuyển trạng thái thì bản sao chưa biết.
- **Bước tiếp theo:** làm S01.
- **Tài liệu đi kèm:** không có.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
