# PID-00052 — Báo cáo thực thi

**Trạng thái:** Xong — chờ QC

- **Ticket:** [PID-00052](../../../docs/tickets/issues/PID-00052/index.html) · **Luồng:** research · **Giai đoạn:** PH-02
- **Nhánh:** `research/pid-00052-evidence-integration` · **PR:** [#186 (nháp)](https://github.com/toilatrung/sires/pull/186)
- **Cập nhật:** 11/12/2026
- **Triển khai:** [implement.md](implement.md) · **Self-QC:** [self-qc.md](self-qc.md)

## 1. Tóm tắt

PR triển khai S01–S09. [PID-00163 #185](https://github.com/toilatrung/sires/pull/185) đã merge vào `develop` ngày 10/12/2026, mở H11 cho S07 và S08.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái |
| --- | --- | --- |
| S01 | Drizzle schema và quy tắc trạng thái | Đã viết mã, xem Self-QC |
| S02 | Sự kiện trạng thái và audit | Đã viết mã, xem Self-QC |
| S03 | Client và stub Knowledge, Library | Đã viết mã, xem Self-QC |
| S04 | Consumer cập nhật bản sao | Đã viết mã, xem Self-QC |
| S05 | Loại và khôi phục evidence | Đã viết mã, xem Self-QC |
| S06 | Danh sách evidence và truy xuất RAG | Đã viết mã, xem Self-QC |
| S07 | Ghi evidence theo lô | Đã viết mã, xem Self-QC |
| S08 | Đọc evidence trong ngữ cảnh | Đã viết mã, xem Self-QC |
| S09 | Tìm tiêu đề artifact | Đã viết mã, xem Self-QC |

## 3. Kết quả

`check-pid.mjs PID-00052` và kiểm hồ sơ `--result` đều đạt, 0 cảnh báo. Kết quả kiểm thử từng lần được ghi trong [Self-QC](self-qc.md).

## 4. Việc còn lại

Kiểm tra hội tụ với Knowledge và Library thật thuộc PH-06. Kết quả hiện tại xác nhận phần xây với PostgreSQL và stub theo hợp đồng.

## 5. Yêu cầu thêm ở lần 1

Người dùng chốt tạm S07 và S08 để triển khai và kiểm thử trong phiên. Quyết định được lưu vào clipboard theo yêu cầu. Đã sao chép và đọc lại thành công.

- Offset tính theo Unicode code point từ đầu trang, khoảng `[start, end)`. Trừ offset bắt đầu chunk trước khi cắt. PID-00163 trả `RangeError` cho offset không nguyên, âm, vượt biên, khoảng đảo hoặc chỉ số UTF-16 giữa cặp surrogate.
- S07 lưu nguyên văn, vị trí gốc theo trang và provenance. Knowledge báo khớp nhưng trả vị trí sai hoặc ngoài chunk thì trả `500 internal_error` cho cả lô, không ghi và không lưu `Idempotency-Key`. Từ chối nghiệp vụ vẫn có mã từng mục.
- S08 dùng offset hợp lệ. Evidence cũ thiếu offset chỉ dò quote nếu có đúng một kết quả khớp nguyên văn. Offset sai, đoạn cắt khác quote, vị trí mơ hồ, chunk mất hoặc Knowledge lỗi thì vẫn trả 200 cùng evidence và bỏ `before`/`after`.

## 6. Cần PO và tài liệu đi kèm

- **Còn mở:** QC độc lập cho lượt khôi phục S07/S08. Các endpoint Knowledge và Library trả 404 trong lượt kiểm dịch vụ thật trước đó.
- **Tài liệu đi kèm:** Không có.

## Lần 2 — 08/12/2026

- Rút S07/S08 khỏi PR theo H11. Mã thử nghiệm trước QC còn ở commit `c4f79c4`.
- Đưa contracts và cấu hình Vitest trong CI về trạng thái của `develop`. Bản vá cross-spawn đã vào `develop` qua #184.

## Lần 3 — 11/12/2026

- Mở lại hai endpoint Research sau khi H11 được gỡ. Dùng helper của `@sires/contracts` để cắt quote và ngữ cảnh theo code point.
- Lệnh gọi Knowledge và Library mang phạm vi tài khoản và project. S07 hoàn tác giao dịch khi vị trí do Knowledge trả không hợp lệ. S08 vẫn trả evidence nếu thiếu ngữ cảnh.
- Nx affected đạt lint, typecheck, test và build. Research đạt 71/71 test trong 13 file.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
