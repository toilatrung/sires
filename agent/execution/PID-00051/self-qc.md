# PID-00051 — Self-QC của Dev

**Kết luận:** Đạt.

- [Ticket](../../../docs/tickets/issues/PID-00051/index.html) · [Báo cáo](report.md) · [Triển khai](implement.md)
- **Cập nhật:** 06/12/2026

## 1. Lệnh

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx run knowledge:test` | Đạt trên WSL2 với Docker và `SPK05_DATA`. 138 đạt, 1 bỏ qua (phép đo tùy chọn SPK-04 cần `SPK04_SCALE_DB`). Chạy lại 4 ca scan sau khi tăng fixture lên 10 trang, cả 4 đạt. Bản cuối với timeout 180 giây chạy lại trong Nx affected trên WSL2, 138 đạt và 1 bỏ qua. |
| `pnpm nx run knowledge:lint`, `pnpm nx run knowledge:typecheck` | Đạt trên WSL2. Mypy kiểm 12 file nguồn. |
| `pnpm nx affected -t lint typecheck test build` | Đạt trong container Linux qua Docker bridge với Node 24.22.3, gồm 21 dự án và 3 target phụ thuộc. Dùng danh sách file thay đổi tính từ `origin/develop` tại `0ac99ed`, đã gồm các file mới. |
| `uv lock --check` | Đạt trên WSL2. |
| `uv sync --locked --no-dev --package sires-knowledge` | Đạt trong môi trường Linux riêng. Có `pypdfium2==5.15.0` và không có `pdfplumber`. |
| `node scripts/development/check-tracks.mjs --base origin/develop` và `--stdin` trên mọi file ticket | Đạt trên Windows. Luồng `knowledge` và `repo` do `uv.lock` và hồ sơ thực thi. |
| `node scripts/docs/add-license.mjs --check` | Đạt trên Windows, 0 file thiếu giấy phép. |
| `git diff --check` | Đạt trên Windows. |

Trong WSL2 với Node 24.22.3, ba ca migration phải đợi TCP vào cổng localhost đóng và quá giới hạn Vitest 60 giây. Probe cùng cổng xác nhận WSL2 chờ đến timeout, còn Docker bridge trả `ECONNREFUSED`. Chạy lại nguyên bộ test của research, gateway và audit trong Docker bridge với cùng mã và phiên bản Node, lần lượt đạt 46/46, 35/35 và 35/35.

## 2. AC → test

| AC | Kiểm | Kết quả |
| --- | --- | --- |
| PID-00051-AC01 | `test_scan_without_text_layer_is_rejected`, `test_text_layer_rule_boundaries`, `test_end_to_end_layouts` | Đạt |
| PID-00051-AC02 | `test_chunk_text_matches_page_slice`, `test_end_to_end_layouts`, `test_spk05_samples` | Đạt |
| INT-DOC-001-AC01 | `test_size_limit` | Đạt |
| INT-DOC-002-AC01 | `test_scan_without_text_layer_is_rejected`, `test_error_codes_in_contract_enum` | Đạt |
| EVID-INDEX-001-AC01 | `test_chunk_key`, `test_end_to_end_layouts` | Đạt |
| EVID-INDEX-001-AC04 | `test_scan_without_text_layer_is_rejected`, `test_size_limit`, kiểm phụ thuộc chạy | Đạt |

## 3. Edge case

| Mã | Kết quả và bằng chứng |
| --- | --- |
| EC01 | Đạt. Scan thuần, scan dải chữ và scan có bìa trả `no_text_layer` trong `test_scan_without_text_layer_is_rejected` (10 trang). |
| EC02 | Đạt. `test_text_layer_rule_boundaries` kiểm 7/10, 8/10 trang và 199/200 ký tự. |
| EC03 | Đạt. `test_ocr_scan_is_accepted` dùng scan có chữ vô hình. |
| EC04 | Đạt. `test_size_limit` kiểm 52.428.800 và 52.428.801 byte. |
| EC05 | Đạt. `test_page_limit` kiểm 500 và 501 trang. |
| EC06, EC07 | Đạt. `test_corrupt` kiểm file cắt, hỏng, sai định dạng, thiếu magic, rỗng, không trang, có mật khẩu và đường dẫn mất. |
| EC08 | Đạt. `test_gate_never_hangs` kiểm worker quá hạn và thoát đột ngột. |
| EC09 | Đạt. `test_text_layer_rule_boundaries` và `test_no_empty_chunks` kiểm trang trống. |
| EC10 | Đạt. `test_two_column_order` kiểm cột phải xuất hiện trước trong PDF. `test_mixed_layout_keeps_abstract_and_columns_in_order` kiểm tóm tắt rộng, thanh bên và hai cột. |
| EC11 | Đạt. `test_repeated_lines_removed` kiểm header/footer lặp đúng 2/4 trang và số trang. |
| EC12 | Đạt. `test_hyphenation_joined` kiểm marker U+FFFE trong văn bản thô và từ đã nối. |
| EC13 | Đạt. `test_rotated_text_dropped` kiểm chữ lề và nhãn trục xoay. |
| EC14 | Đạt. Chạy `test_spk05_samples` trên 58/58 mẫu có sẵn trong `dist/verification/spk05-data` qua `SPK05_DATA` trong WSL2. Đọc tóm tắt, phần mở đầu và đoạn thân bài của `vi-ssh-cuchi` (11 trang) và `vi-ssh-tayson` (9 trang). Các đoạn đối chiếu giữ dấu, khoảng trắng giữa từ và NFC. Ở trang đầu, đoạn về nông thôn mới và đoạn mở đầu về tiểu thuyết lịch sử giữ thứ tự qua các dòng. |
| EC15, EC16 | Đạt. `test_regions` kiểm các tiêu đề, danh mục đánh số, thứ tự References/phụ lục, thân bài và chuyển trang. |
| EC17 | Đạt. `test_chunks_never_span_pages` và `test_end_to_end_layouts` kiểm đoạn vắt sang trang mới. |
| EC18 | Đạt. `test_long_paragraph_split_by_sentence` kiểm các phần liền câu, vị trí và khóa riêng. |
| EC19 | Đạt. `test_overlap_within_page` kiểm chồng lấn, điểm bắt đầu khác nhau và đổi trang. |
| EC20 | Đạt. `test_chunk_has_single_region` kiểm ba vùng. |
| EC21 | Đạt. `test_deterministic` và `test_end_to_end_layouts` chạy lặp đầu vào. |
| EC22 | Đạt. `test_unmapped_characters_kept` kiểm ký tự thay thế, vùng riêng và điều khiển. |
| EC23 | Đạt. Rà `gate.py` và `layout.py`. Thư viện chỉ gọi API đọc tài liệu, text page, góc và tọa độ ký tự. Không có lệnh khởi tạo form hay script. |
| EC24 | Đạt. `test_extraction_failure_is_corrupt` mô phỏng lỗi PDFium trên trang thứ hai sau khi cổng đạt. |

## 4. Tự kiểm

- [x] Đối chiếu 6 AC, 24 edge case, O1–O8 và phạm vi các slice.
- [x] Mã lỗi khớp AsyncAPI. Dữ liệu trả về khớp các trường PID-00105 cần dùng của `app.source_document`, `app.chunk` và `app.chunk_text`.
- [x] Thư viện thuần trong luồng `knowledge`. Các quy tắc thao tác APR, chuyển trạng thái, model, dịch vụ, outbox, migration và giao diện không áp dụng.
- [x] Mã, test và README nằm đúng đường dẫn. `uv.lock` sinh lại bằng uv. Không có thay đổi nguồn tài liệu, hợp đồng, migration, file sinh khác hoặc dữ liệu mẫu.
- [x] Đã rà trực tiếp mã và test. Không có mã gỡ lỗi trong các file của ticket.

## 5. Tự đối chiếu (spec-converge-skill, DEC-58)

| G | Loại | Mức | Mô tả | Bằng chứng sau sửa |
| --- | --- | --- | --- | --- |
| G1 | partial | HIGH | Bố cục có thanh bên từng làm xen chữ lề vào phần tóm tắt của hai mẫu tiếng Việt. | `layout.py` tách thanh bên theo dải và theo cột. `test_mixed_layout_keeps_abstract_and_columns_in_order` đạt. Đọc lại hai mẫu ở EC14. |
| G2 | partial | HIGH | Mẫu hợp lệ 500 trang hết thời gian 60 giây khi chạy cùng các target workspace. | Tăng timeout chung lên 180 giây theo quyền chọn của S01. Chạy lại mẫu 500 trang và ca worker treo hoặc thoát bất thường trên WSL2, 2/2 đạt. |

Sau khi sửa và đối chiếu lại đầu ra, AC, phạm vi và yêu cầu kiến trúc, không còn khoảng trống CRITICAL hoặc HIGH trong mã PID-00051.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
