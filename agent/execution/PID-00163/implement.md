# PID-00163 — Triển khai

- **Ticket:** [PID-00163](../../../docs/tickets/issues/PID-00163/index.html) · **Báo cáo:** [report.md](report.md)
- **Cập nhật:** 09/12/2026

## 1. Luồng đã triển khai

1. Bên gọi import ba hàm qua [entry point của `@sires/contracts`](../../../libs/ts/contracts/src/index.ts).
2. [Module `code-point.ts`](../../../libs/ts/contracts/src/code-point.ts) kiểm tra offset là số nguyên an toàn không âm và duyệt chuỗi bằng iterator của JavaScript. Mỗi lượt đếm một code point và cộng số code unit UTF-16 tương ứng.
3. Hai hàm chuyển đổi trả về vị trí ở hệ đếm đích. Hàm cắt đổi cả hai biên sang chỉ số UTF-16 rồi gọi `String.slice` ngay trên chuỗi nguồn. Vị trí sai ném `RangeError`.

## 2. Hàm, thuật toán, class ảnh hưởng cao

| Hàm trong `code-point.ts` | Hành vi | Kiểm chứng |
| --- | --- | --- |
| `codePointToUtf16Index` | Dừng tại biên code point cần tìm. Chấp nhận vị trí cuối chuỗi. | Đổi qua lại mọi biên trên mẫu có ký tự ngoài BMP |
| `utf16IndexToCodePoint` | Đếm số code point đến vị trí UTF-16. Báo lỗi khi bước duyệt vượt qua chỉ số nằm giữa một cặp surrogate. | Đổi qua lại mọi biên và từ chối chỉ số trong cặp surrogate |
| `sliceByCodePoint` | Kiểm tra hai biên theo code point, từ chối khoảng đảo và cắt nguyên văn theo khoảng nửa mở. | Cắt qua emoji, chữ Hán mở rộng và dấu kết hợp, giữ nguyên NFC/NFD |

## 3. Quyết định kỹ thuật trong phạm vi

- Duyệt chuỗi với `for…of` để xử lý cả cặp surrogate lẫn surrogate đơn lẻ. Phép chuyển đổi dùng bộ nhớ phụ O(1) và thời gian O(n) trong trường hợp xấu nhất, với n là độ dài chuỗi.
- Cắt trên chuỗi gốc để giữ nguyên code unit. Hai lượt chuyển đổi dùng chung hàm kiểm tra biên.
- Chạy test Unicode bằng `node --test` trong script test hiện có. Fixture của test sinh kiểu và kiểm drift chép thêm module mới vì entry point đã tham chiếu file này.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
