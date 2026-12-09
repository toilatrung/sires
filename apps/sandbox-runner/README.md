# sandbox-runner

Luồng `sandbox-runner` (TypeScript, NestJS). Kế hoạch: [docs/tickets mục 3](../../docs/tickets/sections/03-track-plans.html#s-3-13).

## Phạm vi sở hữu

Controller nhận `sandbox.build`, build LaTeX và render Mermaid trong sandbox gVisor không mạng (kiến trúc 9).

| Mục | Giá trị |
| --- | --- |
| Database | Không có |
| Cổng cục bộ | 3109 (ghi đè bằng biến `PORT`) |
| Hợp đồng | Lệnh `sandbox.build`, phản hồi `sandbox.reply.*` trong `events/asyncapi.yaml` |
| Bản sao chỉ đọc | Chưa có. Ghi ở đây khi service giữ bản sao dữ liệu của service khác (kiến trúc 3.6.2). |

## Chạy

```bash
pnpm --filter @sires/sandbox-runner dev
```

Image sandbox chạy job LaTeX và Mermaid theo kiến trúc 9.

## Ranh giới

Chỉ luồng `sandbox-runner` sửa thư mục này. Không import mã hay đọc database của service khác; gọi qua hợp đồng ở `docs/api-design` (quy tắc 1.4.1–1.4.6, [docs/tickets mục 1](../../docs/tickets/sections/01-tracks-and-boundaries.html#s-1-4)). Migration đặt ở `migrations/`, giá trị Helm riêng ở `deploy/values.yaml`.

## Image LaTeX và Mermaid

PID-00054 cung cấp hai image độc lập. Cách build, phiên bản, điểm vào và
lệnh kiểm nằm trong [README LaTeX](sandbox/latex/README.md) và
[README Mermaid](sandbox/mermaid/README.md). Chạy cả hai bộ kiểm bằng Docker
trong WSL với `--runtime runc` và `--runtime runsc`.

Các job chạy trong gVisor với UID/GID 65532, rootfs chỉ đọc, tmpfs `/work`,
mount chỉ đọc trên `/tmp`, không mạng, bỏ capability và bật `no-new-privileges`. Mermaid chặn request
trước khi điều hướng. Chromium chạy `--no-sandbox` ở mọi runtime (H2). Dưới
runsc/KVM, Chromium tự dựng được sandbox nhưng image vẫn tắt nó để dùng một
cấu hình chung (H10); node pool có bỏ cờ hay không do AQ-14 quyết. Seccomp của
gVisor bảo vệ Sentry. Hồ sơ seccomp của pod
không áp lên syscall của tiến trình bên trong sandbox với cấu hình gVisor mặc
định.

PID-00080 phụ trách pool và deadline. PID-00096 nối hợp đồng
`sandbox.build` / `sandbox.reply.*`. PID-00112 phụ trách node pool gVisor.
CI, registry và cấu hình tích hợp image thuộc ticket infra riêng.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../LICENSES.md).
