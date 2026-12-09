# Image LaTeX

`sires-sandbox-latex:texlive2022-1` dùng TeX Live 2022 của Debian 12, pdfLaTeX,
XeLaTeX và latexmk. Các gói Debian đến từ snapshot `20261119T000000Z`.
`packages.txt` liệt kê các gói cài trực tiếp. Manifest phiên bản thực tế nằm ở
`/opt/sires/packages.tsv`. Giá trị `imageVersion` ở đầu log lấy từ
`/opt/sires/image-version` và trùng nhãn OCI `org.opencontainers.image.version`.

Chạy từ gốc repo trong WSL:

```sh
docker build -t sires-sandbox-latex:texlive2022-1 apps/sandbox-runner/sandbox/latex
bash apps/sandbox-runner/sandbox/latex/test.sh --runtime runc
bash apps/sandbox-runner/sandbox/latex/test.sh --runtime runsc
```

Chuẩn bị bản thảo, ảnh và bibliography trong tmpfs `/work`, rồi gọi
`latex_build pdflatex main.tex` hoặc `latex_build xelatex main.tex`. Đọc PDF và
log trong `/work` trước khi dọn container. Image chạy với UID/GID 65532 và
rootfs và mount `/tmp` chỉ đọc. `latexmk` bỏ qua file cấu hình của bản thảo. Cấu hình TeX vô
hiệu hóa shell escape và giới hạn đường dẫn đọc, ghi, kể cả khi gọi engine
trực tiếp. Gói thiếu xuất hiện trong log TeX. Thêm gói bằng cách cập nhật
`packages.txt`, build và phát hành phiên bản mới.

Script kiểm chạy không mạng với 120 giây, 2 GiB RAM và tmpfs 500 MB. Đối
chiếu khả năng tái lập bằng cùng nguồn, `imageVersion` và manifest package.
Metadata thời gian và ID trong PDF có thể tạo ra khác biệt từng byte.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../../LICENSES.md).
