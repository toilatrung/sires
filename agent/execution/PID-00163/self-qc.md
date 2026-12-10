# PID-00163 — Self-QC của Dev

**Kết luận:** Đạt — S01 đáp ứng O1–O4, AC01–AC02 và EC01–EC10 trên commit mã `163a371b`.

- **Ticket:** [PID-00163](../../../docs/tickets/issues/PID-00163/index.html) · **Báo cáo:** [report.md](report.md) · **Triển khai:** [implement.md](implement.md)
- **Cập nhật:** 09/12/2026

## 1. Lệnh

| Kiểm tra | Kết quả và nguồn |
| --- | --- |
| `node --test libs/ts/contracts/scripts/code-point.spec.mjs` | Chạy lại trên Node 24, đạt 9/9. Node phát cảnh báo về kiểu module. |
| CI GitHub trên `163a371b` | `typescript`, `tracks` và `build` đều đạt trong [CI run 48141190481](https://github.com/toilatrung/sires/actions/runs/48141190481). |
| `@sires/contracts:test`, lint, typecheck, build và kiểm tra export | [Self-QC trên PR #185](https://github.com/toilatrung/sires/pull/185) ghi nhận 23/23 test và các bước còn lại đều đạt. |
| `pnpm nx affected -t lint typecheck test build` | [Self-QC trên PR #185](https://github.com/toilatrung/sires/pull/185) ghi nhận 64 tác vụ hoàn tất trên WSL2. Phiên bổ sung hồ sơ không chạy lại toàn bộ bộ kiểm này. |

## 2. AC → test

Các test nằm trong [`code-point.spec.mjs`](../../../libs/ts/contracts/scripts/code-point.spec.mjs).

| AC | Test | Kết quả |
| --- | --- | --- |
| PID-00163-AC01 | `slices the original code points with an exclusive end`, `never splits a surrogate pair`, `keeps the text unnormalized` | Đạt |
| PID-00163-AC02 | `converts every code point boundary in both directions` và các ca từ chối vị trí sai | Đạt |

## 3. Edge case

| Ca | Kết quả | Kiểm chứng |
| --- | --- | --- |
| EC01 | Đạt | Cắt nguyên văn có emoji và chữ Hán mở rộng |
| EC02 | Đạt | Cắt tại hai phía của một cặp surrogate |
| EC03 | Đạt | Vị trí đầu, cuối và khoảng rỗng hợp lệ |
| EC04 | Đạt | Chuỗi rỗng chấp nhận vị trí 0 và từ chối vị trí 1 |
| EC05 | Đạt | Offset âm, phân số, không an toàn hoặc sai kiểu ném `RangeError` |
| EC06 | Đạt | Vị trí vượt biên và khoảng đảo ném `RangeError` |
| EC07 | Đạt | Chỉ số UTF-16 ở giữa cặp surrogate ném `RangeError` |
| EC08 | Đạt | Mỗi surrogate đơn lẻ đếm là một code point |
| EC09 | Đạt | Cắt riêng được dấu kết hợp |
| EC10 | Đạt | Giữ nguyên văn bản NFC và NFD |

## 4. Tự kiểm

- [x] Đối chiếu cả bốn đầu ra với mã và test. Ba hàm ở đúng module, được export từ entry point và bộ test được thêm vào script `test`.
- [x] Đối chiếu diff với ranh giới S01. Hai file test fixture bổ sung bản sao của module mới để giữ kiểm tra sinh kiểu và drift.
- [x] Kiểm tra mã thực thi và test Unicode. S01 chỉ gồm các hàm thuần, nên các mục về giao diện, API, dữ liệu, sự kiện và migration không áp dụng.

## 5. Tự đối chiếu (spec-converge-skill, DEC-58)

Mã, test và kết quả CI đáp ứng phạm vi S01. Khoảng trống về ba file hồ sơ trong PR đã được xử lý bằng lần bổ sung này. QC độc lập vẫn chờ PO.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
