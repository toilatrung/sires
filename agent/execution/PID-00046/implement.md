# PID-00046 — Triển khai

- **Báo cáo:** [report.md](report.md)
- **Cập nhật:** 11/12/2026

## 1. Luồng đã triển khai

Gateway gọi sáu route Workflow bằng token nội bộ. Hai route đọc trả danh sách theo tài khoản và chi tiết có bước, checkpoint gần nhất. Bốn route ghi dùng `Idempotency-Key` và so `If-Match` với `row_version` dưới khóa hàng, trong cùng giao dịch với thay đổi và outbox. Lệnh phát lại cùng khóa nhận phản hồi đã lưu.

`listWorkflows` nhận cả bộ lọc `status` phân cách bằng dấu phẩy theo hợp đồng và tham số lặp do web gửi. Engine đọc cả trang trong một truy vấn PostgreSQL.

Monitoring và Discover gửi `If-Match` từ `rowVersion` đã đọc. Khi nhận xung đột, client đọc lại Workflow để hiển thị trạng thái và phiên bản hiện tại.

`WorkflowEngine` tạo Workflow và các bước theo thứ tự rồi gọi cổng giao việc. Agent Run hiện hành hoàn tất thì engine lưu Step Succeeded và checkpoint trong một giao dịch. Checkpoint chụp trạng thái mọi bước, toàn bộ `outputRefs` kèm version theo thứ tự bước và các prompt đang mở. Pause đợi Agent Run hiện tại kết thúc, hoặc chuyển ngay sang Paused nếu đang chờ prompt. Resume trở lại Waiting for User nếu prompt chặn còn Open.

Sweeper chọn Workflow Running có Agent Run Running mất heartbeat. Sau khi khóa hàng, engine kiểm lại heartbeat và run hiện hành. Kết quả đến trước thì sweeper bỏ qua; sweeper đến trước thì đánh dấu run Failed, ghi usage chưa có dữ liệu và chuyển workflow Interrupted. Recovery decision tiếp tục từ checkpoint nhất quán, chạy lại bước dừng với Agent Run mới hoặc hủy.

Khi checkpoint gần nhất không nhất quán, chi tiết Workflow Interrupted trả checkpoint nhất quán trước đó có sequence cao nhất. Monitoring báo các bản chụp không dùng được trước khi Researcher xác nhận. Lệnh `continue` kiểm lại lựa chọn dưới khóa giao dịch, cập nhật con trỏ và ghi cảnh báo vào Audit Event. Engine giữ đầu ra đã đăng ký và tiếp tục ở bước chưa Succeeded đầu tiên. Nếu hết checkpoint nhất quán, `continue` trả `409 invalid_transition`.

## 2. Hàm, thuật toán, class ảnh hưởng cao

- `WorkflowController` xác thực token gateway, ánh xạ sáu operation và trả ETag cho chi tiết hoặc thay đổi Workflow.
- `WorkflowOutbox` khởi chạy relay của platform với `DATABASE_SYSTEM_URL` và `RABBITMQ_URL`. Relay ghi thời điểm phát khi RabbitMQ xác nhận và bàn giao lease trước khi đóng kết nối database.
- `WorkflowEngineService.applyAction` kết hợp idempotency, khóa hàng, so phiên bản, kiểm state machine của PID-00019 và ghi outbox.
- `completeRun`, `sweep` và `attachRun` phối hợp theo con trỏ Agent Run hiện hành. `attachRun` giữ nguyên số lần thử khi giao lại do Recovery decision.
- Migration `0003_workflow_subject_and_scholar.sql` thêm cặp subject và ba cột hạn mức. Câu UPDATE điền 20 và 0 cho workflow `discovery` đã có trước khi áp ràng buộc.

## 3. Quyết định kỹ thuật trong phạm vi

- Giao dịch HTTP dùng vai trò `_app` với phạm vi tài khoản. Sweeper dùng vai trò `_system` và khóa theo từng Workflow. Lượt quét đầu chạy khi service khởi động. Với chu kỳ quét 10 giây, ngưỡng 110 giây dùng phần thời gian còn lại trong mốc phát hiện 2 phút của kiến trúc 5.4.
- `WORKFLOW_DISPATCH` là cổng trong giao dịch. Stub mặc định nhận yêu cầu. Test dùng một implementation ghi Agent Run Pending vào PostgreSQL. PID-00047 sẽ nối cổng vào worker thực.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
