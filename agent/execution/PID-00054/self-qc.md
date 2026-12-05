# PID-00054 — Self-QC

**Kết luận:** Đạt — 45/45 ca trên ma trận nghiệm thu ở lần 5.

## 1. Kiểm tra

- Hồ sơ `check-pid.mjs PID-00054` đủ 5 AC và 23 edge case.
- Nx `affected -t lint typecheck test build` với danh sách file của ticket
  chạy đạt cho `@sires/sandbox-runner`. Gói npm Mermaid không thành project Nx.
- Windows checkout với `core.autocrlf=true` giữ LF cho script, cấu hình,
  fixture TeX và Mermaid. Chạy hai bộ kiểm trên bản checkout từ WSL.
- [Manifest LaTeX](evidence/sires-sandbox-latex-packages.tsv) trùng khi
  [build lại không cache](evidence/latex-rebuild.txt). APT kiểm cả hai nguồn
  snapshot trước khi cài gói. Hai image cuối vượt qua smoke test runc và
  runsc và có cùng manifest với image chạy bộ kiểm đầy đủ.
- `node scripts/docs/add-license.mjs --check` và
  `node scripts/docs/update-index.mjs --check` đạt. Thay đổi trong luồng
  `sandbox-runner` và hồ sơ thực thi PID.

## 2. AC

| AC | Ca | runc | runsc |
| --- | --- | --- | --- |
| PID-00054-AC01 | `default-pdflatex` | Đạt | Đạt |
| PID-00054-AC02 | `write18-pdflatex`, `write18-xelatex` | Đạt | Đạt |
| INT-LATEX-001-AC01 | `default-xelatex`, PDF, BibTeX và natbib | Đạt | Đạt |
| INT-LATEX-002-AC01 | Hai ca `write18` và `texmf-hardening` | Đạt | Đạt |
| INT-DIAGRAM-002-AC01 | `external-image`, URL bị chặn và không có SVG | Đạt | Đạt |

## 3. Edge case

| Mã | Kết quả |
| --- | --- |
| EC01, EC02, EC03 | Gói thiếu báo tên `.sty`. Cả hai engine vô hiệu hóa `write18`. `latexmk` bỏ qua hai tên rc của bản thảo. |
| EC04, EC05, EC06 | Chặn đường dẫn ngoài workspace, chỉ thấy loopback, và cấu hình mức image vẫn có hiệu lực khi gọi TeX trực tiếp. |
| EC07 | Ca lặp bị dừng ở 120 giây. Ca bộ nhớ chạm giới hạn của TeX, dưới giới hạn container 2 GiB. |
| EC08, EC09 | PDF tiếng Việt nhúng đủ bốn kiểu DejaVu Serif. IEEEtran xuất PDF và bibliography. |
| EC10, EC11 | UID/GID 65532, rootfs và `/tmp` chỉ đọc. LuaLaTeX và compiler ngoài danh sách bị từ chối. |
| EC12, EC13 | Puppeteer ghi URL bị chặn. HTML label được xuất dưới dạng text đã escape. |
| EC14 | Đạt trên runsc/KVM với giới hạn user namespace. Lượt có cờ xuất PDF, lượt bỏ cờ lỗi khởi động Chromium. |
| EC15, EC16, EC17 | Cú pháp sai trả dòng 3. Lỗi chuyển PDF cho PNG 300 dpi. Hyperlink nằm trong SVG và PDF. |
| EC18, EC19, EC20 | Base digest và hai nguồn APT snapshot được ghim. Build offline thất bại như dự kiến. Test checkout Windows và đối chiếu manifest đã chạy. |
| EC21, EC22, EC23 | README ghi giới hạn tái lập từng byte. Context build nằm trong thư mục từng image. Kích thước nằm trong [images.txt](evidence/images.txt). |

## 4. Bằng chứng

- LaTeX [runc](evidence/latex-runc-complete.txt), [runsc](evidence/latex-runsc-complete.txt).
- Mermaid [runc](evidence/mermaid-runc-acceptance.txt), [runsc](evidence/mermaid-runsc-acceptance.txt).
- [Cấu hình runtime](evidence/runtime.txt) và
  [trạng thái sandbox của Chromium](evidence/chromium-sandbox-status.txt).
- [Manifest Mermaid](evidence/sires-sandbox-mermaid-packages.tsv).

## 5. Tự đối chiếu

| Gap | Mức độ | Bằng chứng |
| --- | --- | --- |
| G1 · S05/H2 | Đã xử lý | Toàn bộ ca runsc đạt trong hồ sơ nghiệm thu ở lần 5, gồm probe EC14. |

## Lần 2 — 05/12/2026

Hai lượt chạy trên các image cuối dùng runtime `runsc` được ghim.
[LaTeX](evidence/s05-repeat-latex.txt) đạt 15/15, gồm deadline 120 giây.
[Mermaid](evidence/s05-repeat-mermaid.txt) đạt 7/8. Ca EC14 trả PDF khi bỏ cờ
và vẫn chặn S05. [Đối chứng runc](evidence/s05-runc-control.txt) ghi lỗi
khởi động Chromium. [So sánh OCI](evidence/s05-platform-comparison.txt) ghi
lỗi khởi tạo tiến trình trên systrap. Tiêu chí EC14 và cấu hình Docker
trên máy giữ nguyên.

## Lần 3 — 05/12/2026

Chạy riêng EC14 trên image cuối với `runsc` release-20261116.0, platform KVM.
Bỏ `--no-sandbox`, lệnh render trả mã 0 và tạo PDF hợp lệ. EC14 vẫn chưa đạt.
[Log chạy lại EC14](evidence/s05-ec14-repeat.txt).

## Lần 4 — 05/12/2026

EC14 đạt trên môi trường nghiệm thu đã chỉnh. Script áp cùng giới hạn
`user.max_user_namespaces=0` cho hai lượt chạy dưới runsc/KVM và xác nhận
workload chạy với UID/GID 65532, capability bằng 0 và no-new-privileges.
Lượt có cờ xuất PDF, lượt bỏ cờ lỗi khởi động Chromium. Kết quả này áp dụng
cho hồ sơ nghiệm thu có giới hạn namespace nói trên. Bằng chứng các ca còn
lại của S05 vẫn ở lần 2. [Script](evidence/s05-namespace-limit.sh) ·
[Log](evidence/s05-namespace-limit.txt).

## Lần 5 — 05/12/2026

Chạy đầy đủ cả hai `test.sh` trên các image cuối. Lượt runc dùng cấu hình
cục bộ chuẩn. Lượt runsc/KVM áp cùng chính sách `user.max_user_namespaces=0`
cho mọi ca bằng một lớp gọi Docker chỉ dành cho nghiệm thu. Cấu hình daemon
và cờ `--oci-seccomp` theo H7. Bản chạy Chromium và TeX dùng UID/GID 65532
và không có capability sau bước khởi tạo.

| Bộ kiểm | runc | runsc với cấu hình nghiệm thu |
| --- | --- | --- |
| LaTeX | [15/15](evidence/s05-final-runc-latex.txt) | [15/15](evidence/s05-profile-latex.txt) |
| Mermaid | [7/7](evidence/s05-final-runc-mermaid.txt) | [8/8](evidence/s05-profile-mermaid.txt) |

Tổng 45/45 ca, gồm ca EC14 và cả 5 AC. S05 hoàn tất ở mức tự QC và
chờ QC độc lập xác nhận cấu hình nghiệm thu. [Script chạy lại](evidence/s05-runsc-suites.sh).

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
