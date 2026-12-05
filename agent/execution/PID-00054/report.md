# PID-00054 — Báo cáo thực thi

**Trạng thái:** Xong — chờ QC

- **Ticket:** [PID-00054](../../../docs/tickets/issues/PID-00054/index.html) · **Luồng:** `sandbox-runner` · **Giai đoạn:** PH-02
- **Nhánh:** `sandbox-runner/pid-00054-images` từ `origin/develop` · **Cập nhật:** 05/12/2026
- [Triển khai](implement.md) · [Self-QC](self-qc.md)

## 1. Tóm tắt

Đã build hai image và đạt cả 5 AC trên runc và runsc. LaTeX đạt 15/15 ca
trên mỗi runtime. Mermaid đạt 7/7 trên runc và 8/8 trên runsc với cấu hình nghiệm thu.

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
  ngoài. Chromium dùng `--no-sandbox` khi chạy sản phẩm theo H2.
- Hai bản build cuối qua smoke test trên cả hai runtime, có manifest trùng
  với bản chạy bộ kiểm đầy đủ, và dùng `apt-get update --error-on=any`. Log offline xác
  nhận build thất bại khi nguồn snapshot mất kết nối. `fontconfig` dùng để
  dựng sẵn font cache và `poppler-utils` dùng để xác minh font.
- Kích thước thực tế và manifest nằm trong mục bằng chứng. Baseline từ
  SPK-06 là 1.298.749.346 byte, SPK-07 là 1.960.013.832 byte.

## 4. Việc còn lại

Chờ QC độc lập kiểm tra bằng chứng và cấu hình nghiệm thu.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- EC14/H2 giữ điều kiện nghiệm thu theo PID. PID-00080 phụ trách pool và deadline.
  PID-00096 nối hợp đồng job/kết quả. PID-00112 phụ trách node pool gVisor.
  CI, registry và tích hợp image thuộc ticket infra riêng.
- Log LaTeX [runc](evidence/latex-runc-complete.txt) và [runsc](evidence/latex-runsc-complete.txt).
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

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
