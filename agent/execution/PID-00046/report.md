# PID-00046 — Báo cáo thực thi

**Trạng thái:** Xong — chờ QC

- **Ticket:** [PID-00046](../../../docs/tickets/issues/PID-00046/index.html) · **Luồng:** `orchestration` · **Giai đoạn:** PH-02
- **Nhánh:** `orchestration/pid-00046-workflow-engine` · **PR:** [#199 vào develop](https://github.com/toilatrung/sires/pull/199)
- **Cập nhật:** 11/12/2026
- **Triển khai:** [implement.md](implement.md) · **Self-QC:** [self-qc.md](self-qc.md)

## 1. Tóm tắt

Đã hiện thực sáu operation Workflow, cơ chế heartbeat và sweeper, Recovery decision, cùng migration cho subject và hạn mức Google Scholar. Kịch bản nghiệm thu chạy trên PostgreSQL và RabbitMQ với cổng giao việc thử nghiệm.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái | File tạo / sửa |
| --- | --- | --- | --- |
| S01 | Workflow, Step và Checkpoint | Đã triển khai | `src/engine/`, `src/db/schema.ts`, migration 0003, OpenAPI và DDL tham chiếu |
| S02 | Heartbeat, sweeper và tranh chấp kết quả | Đã triển khai | `src/engine/workflow-engine.service.ts`, `src/engine/engine.spec.ts` |
| S03 | Recovery decision và giao việc tiếp | Đã triển khai | `src/engine/workflow-engine.service.ts`, `src/engine/workflow.controller.ts`, `src/engine/engine.spec.ts` |

## 3. Kết quả

`check-pid.mjs PID-00046` xác nhận hồ sơ có đủ cấu trúc. AC01 và AC02 đạt trên PostgreSQL. Toàn bộ 34 test orchestration đạt, cùng lint, typecheck và build.

## 4. Việc còn lại

PID-00047 nối Agent Run thực qua cổng `WORKFLOW_DISPATCH` sau khi PR #199 merge vào `develop`.

## 5. Yêu cầu thêm

Quyết định `If-Match` và quy tắc điền hạn mức cho dữ liệu cũ được ghi ở Lần 3.

## 6. Cần PO và tài liệu đi kèm

- **Yêu cầu hợp đồng được xử lý:** [Spec mục 4.2](../../../docs/tickets/issues/PID-00046/specs/index.html#s-4) và OpenAPI đã đồng bộ `If-Match` cho `pauseWorkflow`, `resumeWorkflow`, `cancelWorkflow` và `decideWorkflowRecovery`.
- **Dữ liệu cũ:** Migration điền `limit = 20`, `used = 0` cho các dòng `discovery` đã tồn tại.
- **Tài liệu đi kèm:** Không có.

## Lần 2 — 10/12/2026

- Đã đối chiếu với `origin/develop` tại `cedb26a`. Hồ sơ PID, OpenAPI của orchestration và DDL tham chiếu vẫn giữ nội dung từ lần trước. Hai lệnh `check-pid.mjs PID-00046` và `check-pid.mjs PID-00046 --result` đều đạt với 0 cảnh báo.
- **Đề xuất cho PO về hợp đồng:** Bổ sung `If-Match` và phản hồi `412` cho bốn thao tác ghi đã liệt kê ở mục 6, dùng `rowVersion` mà Workflow kế thừa từ `EntityMeta`. Cách này phù hợp với [DATA-CONC-001](../../../docs/overview/sections/18-data-and-state-specifications.html#req-data-conc-001) và dùng được cột `row_version` hiện có trong DDL.
- **Đề xuất cho PO về dữ liệu cũ:** Điền `limit = 0` và `used = 0` cho workflow `discovery` đã có nếu xác nhận các workflow này chưa dùng Google Scholar. [PID-00100](../../../docs/tickets/issues/PID-00100/index.html) ghi Discovery Agent chạy với hạn mức 0 trước khi PID đó hoàn tất. PC-09 C3 quy định ràng buộc mới nhưng chưa quy định cách điền dữ liệu khi nâng cấp.
- S01 vẫn bị chặn. S02 phụ thuộc S01, S03 phụ thuộc S02. Chưa triển khai mã và chưa chạy test orchestration.

## Lần 3 — 10/12/2026

- Quyết định trong phiên: “tôi chốt triển khai If-Match limit cứ maxping đi vì test mà”. Áp dụng `If-Match` và `412` cho bốn thao tác ghi; hiểu “maxping” là mức tối đa 20 theo hợp đồng và điền số lượt đã dùng bằng 0 cho dữ liệu cũ.
- Hoàn tất S01–S03. Kiểm qua HTTP xác nhận thiếu `If-Match` trả `428`, lệch phiên bản trả `412`. Kiểm PostgreSQL bao gồm tranh chấp với sweeper, checkpoint, khôi phục, rollback và nâng cấp dữ liệu cũ.

## Lần 4 — 10/12/2026

- Nối relay RabbitMQ vào vòng đời của orchestration. Test khởi động service và nhận cả `workflow.created` lẫn `workflow.status_changed` từ broker.
- Kiểm qua HTTP bộ lọc `status` dạng tham số lặp của Agent Activity và dạng phân cách bằng dấu phẩy theo OpenAPI.
- AC02 dừng một instance Nest, giữ dữ liệu trong PostgreSQL và khởi động instance mới. Sweeper phát hiện gián đoạn khi khởi động. Recovery tiếp tục ở bước dở từ checkpoint. Ca DEC-53 kiểm pause và resume khi prompt chặn còn Open.

## Lần 5 — 11/12/2026

- G1: Recovery dùng checkpoint nhất quán gần nhất trước checkpoint hỏng. Monitoring báo phần bản chụp không dùng được và Audit Event ghi lại fallback khi Researcher chọn tiếp tục.
- G2: Checkpoint mới chụp đủ refs và version của mọi bước. Test hồi quy đối chiếu checkpoint nhiều bước trước và sau Recovery, đồng thời kiểm ca không còn checkpoint nhất quán.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
