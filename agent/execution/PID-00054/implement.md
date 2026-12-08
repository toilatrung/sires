# PID-00054 — Hiện thực

## 1. Luồng đã triển khai

`latex_build COMPILER MAIN_FILE` đọc đường dẫn bản thảo trong `/work` và ghi
log có `imageVersion` trước khi gọi `latexmk`. Hỗ trợ `pdflatex` và `xelatex`.
`mermaid_validate` và `mermaid_render` đọc `/work/input.mmd`. Lệnh render kiểm
cú pháp trước khi khởi động trình duyệt.

## 2. Hàm, thuật toán, class ảnh hưởng cao

- TeX Live đọc `texmf.cnf` ở mức image. `latexmk -norc` bỏ qua rc của job.
  Build tạo trước format, font cache, manifest Debian và file phiên bản.
- Mermaid khởi tạo Puppeteer với Chromium chạy `--no-sandbox` ở mọi runtime
  (H2). Handler request chạy trước điều hướng, giới hạn file về bundle đã cài
  và ghi URL bị từ chối. Mermaid dùng cấu hình strict và khóa cấu hình HTML
  label. Cờ `--chromium-sandbox-probe` của `mermaid_render` chỉ dùng cho ca
  kiểm: bỏ `--no-sandbox`, các cờ còn lại giữ nguyên.
- Ca EC14 theo H10 dùng cùng cờ container với các ca khác. Lượt runsc chạy
  `chromium-sandbox-probe`: render bỏ cờ, rồi `fixtures/sandbox-status.mjs`
  mở `chrome://sandbox` và ca kiểm lớp Namespace cùng Seccomp-BPF. Lượt runc
  chạy `chromium-sandbox-control`: render bỏ cờ phải trả mã 3, báo
  `No usable sandbox` và không có artifact.
- `rsvg-convert` chuyển SVG sang PDF. Nếu lỗi, Chromium render lại ở mật
  độ 300 dpi và lệnh thêm metadata `pHYs` vào PNG trước khi ghi kết quả.
- Hai script kiểm chạy fixture đọc từ mount chỉ đọc và chép chúng vào
  tmpfs `/work`. Chúng báo mã thoát từng ca và xóa container hết hạn.

## 3. Lựa chọn triển khai

| Thành phần | Lựa chọn | Kiểm |
| --- | --- | --- |
| LaTeX | TeX Live 2022, `texlive2022-1`, DejaVu Serif đủ bốn kiểu và `pdffonts` | Default, luận văn, IEEEtran |
| Cô lập TeX | `shell_escape=f`, `openin_any=p`, `openout_any=p`, tắt `MKTEX*` | Gọi trực tiếp engine, file rc, tài nguyên ngoài workspace |
| Mermaid | `mermaid11.12.0-1`, npm lock theo SPK-07, Chromium từ Debian snapshot | SVG/PDF, ảnh và liên kết ngoài, HTML label, lỗi cú pháp, PNG, bỏ `--no-sandbox` (probe runsc, đối chứng runc) |
| Runtime | UID/GID 65532, rootfs chỉ đọc, mạng none, RAM 2 GiB, tmpfs 500 MB, deadline 120 s | Cùng script trên runc và runsc |

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
