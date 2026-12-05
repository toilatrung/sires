# PID-00046 — Báo cáo thực thi

**Trạng thái:** Bị chặn — cần hợp đồng If-Match cho thao tác cập nhật workflow

- **Ticket:** [PID-00046](../../../docs/tickets/issues/PID-00046/index.html) · **Luồng:** `orchestration` · **Giai đoạn:** PH-02
- **Nhánh:** `orchestration/pid-00046-workflow-engine` · **PR:** Chưa mở
- **Cập nhật:** 05/12/2026
- **Triển khai:** [implement.md](implement.md) · **Self-QC:** [self-qc.md](self-qc.md)

## 1. Tóm tắt

Slice 0/3 xong. AC 0/2 đã kiểm thử. Quy trình thực thi dừng tại S01 vì spec và OpenAPI khác nhau về điều kiện cập nhật.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái | File tạo / sửa |
| --- | --- | --- | --- |
| S01 | Workflow, Step và Checkpoint | Chặn — cần chốt hợp đồng cập nhật | — |
| S02 | Heartbeat, sweeper và tranh chấp kết quả | Chờ S01 | — |
| S03 | Recovery decision và giao việc tiếp | Chờ S02 | — |

## 3. Kết quả

`check-pid.mjs PID-00046` xác nhận hồ sơ có đủ cấu trúc với 0 cảnh báo. Đối chiếu mục 4.2 với OpenAPI phát hiện khác biệt về `If-Match`.

## 4. Việc còn lại

Sau khi PO đồng bộ hợp đồng và spec, thực hiện S01 đến S03 và chạy nghiệm thu.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- **Yêu cầu hợp đồng:** [Spec mục 4.2](../../../docs/tickets/issues/PID-00046/specs/index.html#s-4) yêu cầu cập nhật dùng `If-Match`. OpenAPI của `pauseWorkflow`, `resumeWorkflow`, `cancelWorkflow` và `decideWorkflowRecovery` chỉ khai báo `Idempotency-Key` và `X-CSRF-Token`, không có `If-Match` hoặc phản hồi `412` khi lệch phiên bản. PO xác nhận operation nào bắt buộc điều kiện phiên bản rồi đồng bộ OpenAPI hoặc spec theo quyết định.
- **Còn mở:** S01 bổ sung ràng buộc yêu cầu hai cột hạn mức Google Scholar khác NULL cho mọi workflow loại `discovery`. Migration cần quy tắc điền dữ liệu cho các workflow `discovery` đã tồn tại. PO xác nhận giá trị hoặc nguồn dữ liệu cho hai cột khi nâng cấp.
- **Tài liệu đi kèm:** Không có.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
