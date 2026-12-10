# Image Mermaid

`sires-sandbox-mermaid:mermaid11.12.0-1` dùng Mermaid CLI và Mermaid 11.12.0,
jsdom 26.1.0 từ lock npm riêng, cùng Chromium và `rsvg-convert` từ snapshot
Debian `20261119T000000Z`. Manifest Debian nằm ở `/opt/sires/packages.tsv`.
Log dùng `/opt/sires/image-version`, trùng nhãn OCI
`org.opencontainers.image.version`.

Chạy từ gốc repo trong WSL:

```sh
docker build -t sires-sandbox-mermaid:mermaid11.12.0-1 apps/sandbox-runner/sandbox/mermaid
bash apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runc
bash apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runsc
```

Đặt nguồn tại `/work/input.mmd`. Gọi `mermaid_validate` để kiểm cú pháp hoặc
`mermaid_render` để kiểm và xuất `output.svg` cùng `output.pdf`. Nếu chuyển
PDF lỗi, lệnh xuất `output.png` ở 300 dpi và ghi cảnh báo. Đọc artifact trước
khi dọn container. Lỗi cú pháp ghi số dòng, còn yêu cầu tải tài nguyên bị chặn
ghi URL và trả lỗi.

Chạy với gVisor, UID/GID 65532, rootfs chỉ đọc, tmpfs `/work`, mount chỉ đọc trên `/tmp`, bỏ toàn bộ
capability và tắt mạng. Chromium dùng `--no-sandbox` ở mọi runtime (H2), cùng
`--disable-dev-shm-usage`, `--disable-background-networking`,
`--disable-component-update`, `--no-first-run`, `--disable-sync` và
`--no-proxy-server`. Puppeteer bật chặn request trước điều hướng. Nó chỉ cho
phép file trong bundle cài sẵn, `data:` và `about:`. Mermaid dùng
`securityLevel: strict` và tắt HTML label. Link ngoài vẫn nằm trong SVG và PDF
và không được tải trong lúc render. Preview web hiển thị SVG dạng ảnh theo H6.

Hai ca kiểm bỏ `--no-sandbox` (EC14, H10) dùng cùng cờ container với các ca
còn lại. Dưới runsc platform KVM, ca `chromium-sandbox-probe` vẫn render được,
và trang `chrome://sandbox` báo Chromium tự dựng sandbox (namespace,
seccomp-BPF). Dưới runc với seccomp mặc định của Docker, ca
`chromium-sandbox-control` cho thấy Chromium báo `No usable sandbox` và không
khởi động. Image vẫn tắt sandbox riêng của Chromium để controller dùng một cấu
hình cho mọi runtime. Node pool có bỏ cờ hay không do AQ-14 (PID-00112) quyết.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../../LICENSES.md).
