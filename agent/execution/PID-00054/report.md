# PID-00054 — Báo cáo thực thi

**Trạng thái:** Xong — chờ QC

- **Ticket:** [PID-00054](../../../docs/tickets/issues/PID-00054/index.html) · **Luồng:** `sandbox-runner` · **Giai đoạn:** PH-02
- **Nhánh:** `sandbox-runner/pid-00054-images` từ `origin/develop` · **Cập nhật:** 08/12/2026
- [Triển khai](implement.md) · [Self-QC](self-qc.md)

## 1. Tóm tắt

Đã build hai image và đạt cả 5 AC trên runc và runsc, chạy bằng lệnh trong
README với cấu hình container của acceptance (lần 6). LaTeX đạt 15/15 và Mermaid
đạt 8/8 trên mỗi runtime, gồm EC14 theo H10.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái | Đầu ra |
| --- | --- | --- | --- |
| S01 | Image LaTeX cố định | Xong | `sandbox/latex/`, `sandbox/.gitattributes` |
| S02 | Cô lập LaTeX | Xong | `texmf.cnf`, fixture và test |
| S03 | Package và font | Xong | Fixture luận văn, IEEEtran và test |
| S04 | Image Mermaid và Chromium | Xong | `sandbox/mermaid/` |
| S05 | Bằng chứng runsc | Xong | `evidence/`, README service |

## 3. Kết quả

- LaTeX dùng TeX Live 2022, XeLaTeX và pdfLaTeX. Luận văn tiếng Việt nhúng đủ
  bốn kiểu DejaVu Serif. Manifest Debian trùng sau build lại không cache.
- Mermaid xuất SVG/PDF, chuyển sang PNG 300 dpi khi lỗi PDF và chặn tải ảnh
  ngoài. Chromium dùng `--no-sandbox` ở mọi runtime theo H2. Dưới runsc/KVM
  Chromium bỏ cờ vẫn dựng được sandbox riêng; dưới runc thì không (EC14, H10).
- Hai bản build cuối qua smoke test trên cả hai runtime, có manifest trùng
  với bản chạy bộ kiểm đầy đủ, và dùng `apt-get update --error-on=any`. Log offline xác
  nhận build thất bại khi nguồn snapshot mất kết nối. `fontconfig` dùng để
  dựng sẵn font cache và `poppler-utils` dùng để xác minh font.
- Kích thước thực tế và manifest nằm trong mục bằng chứng. Baseline từ
  SPK-06 là 1.298.749.346 byte, SPK-07 là 1.960.013.832 byte.

## 4. Việc còn lại

Chờ QC độc lập lần 2. Hồ sơ theo H10 nằm ở PR #189 vào `develop`; PR đó cần
merge trước, rồi nhánh này cập nhật theo `develop` để QC đối chiếu đúng hồ sơ.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- EC14 theo H10 (PO chốt 08/12/2026, hồ sơ ở PR #189). Node pool có bỏ
  `--no-sandbox` hay không là AQ-14, PID-00112 trả lời. PID-00080 phụ trách pool và deadline.
  PID-00096 nối hợp đồng job/kết quả. PID-00112 phụ trách node pool gVisor.
  CI, registry và tích hợp image thuộc ticket infra riêng.
- Lượt nghiệm thu lần 6: LaTeX [runc](evidence/qc1-latex-runc.txt),
  [runsc](evidence/qc1-latex-runsc.txt); Mermaid [runc](evidence/qc1-mermaid-runc.txt),
  [runsc](evidence/qc1-mermaid-runsc.txt); [runtime](evidence/qc1-runtime.txt);
  [image và manifest](evidence/qc1-images.txt).
- Lần 1: log LaTeX [runc](evidence/latex-runc-complete.txt) và [runsc](evidence/latex-runsc-complete.txt).
- Log Mermaid [runc](evidence/mermaid-runc-acceptance.txt) và [runsc](evidence/mermaid-runsc-acceptance.txt).
- [Runtime](evidence/runtime.txt), [probe Chromium](evidence/chromium-sandbox-status.txt)
  và [kích thước, tag, phiên bản](evidence/images.txt).
- [Build LaTeX](evidence/latex-release-build.txt), [build Mermaid](evidence/mermaid-release-build.txt),
  [build LaTeX không cache](evidence/latex-rebuild.txt) và [kiểm nguồn snapshot mất kết nối](evidence/latex-offline-build.txt).
- Manifest [LaTeX](evidence/sires-sandbox-latex-packages.tsv) và [Mermaid](evidence/sires-sandbox-mermaid-packages.tsv).

## Lần 2 — 05/12/2026

Chạy lại hai bộ kiểm S05 với các tag image cuối và runtime `runsc`,
release-20261116.0, platform KVM. LaTeX đạt 15/15. Mermaid đạt 7/8.
Ca EC14 vẫn trả PDF với mã lệnh 0 khi chỉ bỏ `--no-sandbox`.
Giữ nguyên tiêu chí nghiệm thu và trạng thái S05.

- [LaTeX trên runsc](evidence/s05-repeat-latex.txt) · [Mermaid trên runsc](evidence/s05-repeat-mermaid.txt).
- [Probe bổ sung bằng OCI bundle](evidence/s05-platform-comparison.txt):
  systrap báo `out of memory` khi tạo tiến trình sandbox, trước khi Chromium khởi động.
- [Ca đối chứng trên runc](evidence/s05-runc-control.txt):
  Chromium báo `No usable sandbox` và lệnh render trả mã 3. S05 quy định runtime runsc.

## Lần 3 — 05/12/2026

Chạy riêng EC14 trên image cuối với `runsc` release-20261116.0, platform KVM.
Bỏ `--no-sandbox`, lệnh render trả mã 0 và tạo PDF hợp lệ. EC14 vẫn chưa đạt.
[Log chạy lại EC14](evidence/s05-ec14-repeat.txt).

## Lần 4 — 05/12/2026

Theo yêu cầu trong phiên, điều chỉnh riêng môi trường chạy EC14. Hai container
Docker tạm dùng cùng image, fixture, runsc/KVM và giới hạn tài nguyên. Bước
khởi tạo đặt `user.max_user_namespaces=0` trong gVisor, rồi chuyển sang UID/GID
65532, bỏ toàn bộ capability và bật no-new-privileges trước khi chạy Chromium.
Giới hạn chỉ áp dụng trong sandbox của từng container. Giữ cấu hình daemon
và cờ `--oci-seccomp` theo H7.

- Có `--no-sandbox`: tạo SVG và PDF hợp lệ.
- Bỏ `--no-sandbox`: Chromium lỗi ngay lúc khởi động với `No usable sandbox`;
  render trả mã 3 và không có artifact.
- [Script môi trường nghiệm thu](evidence/s05-namespace-limit.sh) ·
  [Log hai lượt đối chứng](evidence/s05-namespace-limit.txt).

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


## Lần 6 — 08/12/2026

Sửa theo QC độc lập của PR #181 (07/12/2026), phiên do PO giao. QC kết luận
Chưa đạt ở S05, EC14: lệnh chuẩn `mermaid/test.sh --runtime runsc` trượt ca
`chromium-sandbox-probe`, còn kết quả 45/45 của lần 5 dựa vào cấu hình
namespace riêng. PO chốt H10 trong phiên: ghi đúng thực tế. Hồ sơ PID sửa ở
PR #189.

- `mermaid/test.sh`, lượt runsc: `chromium-sandbox-probe` render khi bỏ
  `--no-sandbox`, rồi `fixtures/sandbox-status.mjs` in trang `chrome://sandbox`.
  Ca kiểm lớp Namespace và Seccomp-BPF.
- Lượt runc: thêm `chromium-sandbox-control`. Bỏ cờ thì render trả mã 3, log
  có `No usable sandbox` và không có artifact.
- Hai ca dùng cờ container như mọi ca khác và không qua lớp gọi Docker riêng.
  Image, `render.mjs` và bộ kiểm LaTeX không đổi.
- README image Mermaid và README service ghi lý do giữ cờ (H2, H10) và AQ-14.

Chạy lại bằng lệnh trong README, trên commit `2509100`. Máy chạy: WSL kernel
6.18.58.1, runsc release-20261116.0, platform KVM, `oci-seccomp` mặc định.
Hai image build lại từ nhánh, manifest trùng hai file TSV đã ghi (EC20).

| Bộ kiểm | runc | runsc |
| --- | --- | --- |
| LaTeX | [15/15](evidence/qc1-latex-runc.txt) | [15/15](evidence/qc1-latex-runsc.txt) |
| Mermaid | [8/8](evidence/qc1-mermaid-runc.txt) | [8/8](evidence/qc1-mermaid-runsc.txt) |

Tổng 46/46 ca, gồm 5 AC và EC14 trên cả hai runtime.

Bộ LaTeX runc phải chạy hai lần. Lần đầu, ca `default-xelatex` trượt: latexmk
trả mã 12 và báo "didn't generate the expected log file"
([log](evidence/qc1-latex-runc-try1.txt)). Lỗi xảy ra đúng lúc đồng hồ WSL lùi
lúc 11:05:23 UTC, trong khi latexmk chỉ cho lệch 2 giây (`$filetime_slop`).
Trên máy này đồng hồ WSL lùi khoảng 1,98 giây mỗi 30 giây
([journal và số đo](evidence/qc1-wsl-clock.txt)). Lần hai đạt 15/15. Đây là lỗi
của máy chạy kiểm, không phải của image.

Các bằng chứng lần 4 và 5 (`s05-namespace-limit.*`, `s05-runsc-suites.sh`,
`s05-profile-*`) chỉ còn giá trị lịch sử, không dùng để nghiệm thu nữa.

## Lần 7 — 08/12/2026

Đồng bộ nhánh PR #181 theo `develop` và sửa lỗi lint của fixture
`sandbox-status.mjs`. Bốn target lint, typecheck, test và build của
sandbox-runner đạt. PR #189 đã xử lý xung đột tài liệu và chờ duyệt.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
