# PID-00046 — Self-QC của Dev

**Kết luận:** Đạt — AC01 và AC02 trên PostgreSQL với cổng giao việc thử nghiệm

- **Báo cáo:** [report.md](report.md)
- **Cập nhật:** 11/12/2026

## 1. Lệnh

| Lệnh | Kết quả |
| --- | --- |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00046` | Đủ hồ sơ, 0 cảnh báo |
| Test orchestration và kiểm Nx | Chưa chạy do chưa triển khai slice |

## 2. AC → test

| AC | Test dự kiến | Kết quả |
| --- | --- | --- |
| PID-00046-AC01 | `engine.spec.ts` kiểm tranh chấp giữa sweeper và kết quả Agent Run | Chưa chạy |
| PID-00046-AC02 | `engine.spec.ts` kiểm gián đoạn và khôi phục qua checkpoint | Chưa chạy |

## 3. Edge case

| Mã | Nội dung | Kết quả |
| --- | --- | --- |
| EC01 | Sweeper và kết quả đến đồng thời | Chưa kiểm |
| EC02 | Run mất heartbeat và các trường hợp không có Run Running | Chưa kiểm |
| EC03 | Tạo workflow với UUIDv7 cấp trước | Chưa kiểm |

## 4. Tự kiểm

Chỉ bổ sung báo cáo thực thi cho PID này.

## 5. Tự đối chiếu

Chưa chạy vòng self-QC đầy đủ. Mâu thuẫn giữa spec và OpenAPI được ghi tại mục 6 của [báo cáo](report.md).

## Lần 2 — 10/12/2026

| Kiểm tra | Kết quả |
| --- | --- |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00046` | Đủ hồ sơ, 0 cảnh báo |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00046 --result` | Đủ ba file kết quả, 0 cảnh báo |
| Đối chiếu spec S01 và OpenAPI tại `origin/develop` (`cedb26a`) | Vẫn thiếu hợp đồng `If-Match` và phản hồi `412` cho bốn thao tác ghi |
| Đối chiếu S01 và PC-09 C3 | Chưa có quy tắc điền hạn mức cho dữ liệu `discovery` đã tồn tại |
| Test orchestration, AC01–AC02 và EC01–EC03 | Chưa chạy. S01 bị chặn và S02–S03 phụ thuộc S01 |

## Lần 3 — 10/12/2026

| Lệnh hoặc kiểm tra | Kết quả |
| --- | --- |
| `pnpm --filter @sires/orchestration typecheck`, `test`, `build` | Đạt. 32 test trong 6 file |
| `pnpm nx run-many -p @sires/orchestration -t lint typecheck test build --parallel=2` | Đạt ở vòng Nx. Test được chạy lại sau khi thêm ca tạo workflow đồng thời |
| Redocly lint và bundle OpenAPI | Đạt, có ba ngoại lệ lint cấu hình sẵn |
| Sinh TypeScript từ hợp đồng và typecheck `@sires/contracts` | Đạt |
| `pnpm nx run @sires/web:lint`, `typecheck`, `build` | Đạt sau khi cập nhật năm lời gọi workflow gửi `If-Match` |
| Vitest `workflow.spec.tsx` và `discover.spec.tsx` | 53/53 test đạt |
| `pnpm nx affected -t lint typecheck test build --base origin/develop --parallel=2` | Chưa đạt toàn repo. Dừng lượt chạy khi các tiến trình pytest kéo dài và `sires-common:test` đã báo lỗi |
| `node scripts/docs/update-index.mjs --check`, `git diff --check` | Đạt |
| `node scripts/docs/add-license.mjs --check` | File của PID đạt. Lần chạy cùng Nx phát hiện hai `.gitignore` sinh ra trong cache Python ngoài PID |
| `check-tracks.mjs` | Mã service thuộc luồng orchestration. Worktree tích hợp có thêm OpenAPI và hai khu vực web cần đồng bộ với header bắt buộc. Checker cảnh báo khi gộp bốn luồng vào một PR |

| Tiêu chí | Bằng chứng | Kết quả |
| --- | --- | --- |
| AC01, EC01 | `engine.spec.ts`: kết quả Agent Run tranh chấp với sweeper dưới khóa hàng. Kiểm trạng thái, checkpoint và thứ tự sự kiện | Đạt |
| AC02, EC02 | `engine.spec.ts`: sweeper bỏ qua run Pending, giữ bước đã xong và checkpoint khi Recovery decision giao lại bước bị gián đoạn | Đạt |
| EC03 | `engine.spec.ts`: UUIDv7 cấp trước được giữ, yêu cầu tạo phát lại chỉ giao một lần | Đạt |
| DATA-CONC-001 | `engine.spec.ts`: kiểm qua HTTP cả bốn route, thiếu header trả 428 và lệch trả 412. Phát lại idempotent nhận phản hồi đã lưu | Đạt |
| DATA-IDEMP-002, rollback, agent_not_ready | `engine.spec.ts`: cạnh tranh cùng Task, lỗi giao bước trong giao dịch và agent chưa sẵn sàng | Đạt |
| PC-09 C2–C3 | `migration.spec.ts`: DDL và schema sau migration khớp, dữ liệu discovery cũ nhận 20/0 | Đạt |

Tự đối chiếu theo `spec-converge-skill`: hai sự kiện nghiệp vụ đi qua outbox, thao tác HTTP dùng RLS theo tài khoản, trạng thái workflow dùng khai báo của PID-00019. Cổng giao việc và test dùng stub theo phạm vi PID-00046. Kiểm tích hợp worker thật thuộc PID-00047.

## Lần 4 — 10/12/2026

| Phát hiện đã kiểm lại | Bằng chứng | Kết quả |
| --- | --- | --- |
| B4 — outbox cần relay trong service | Test boot `AppModule`, consumer nhận cả hai sự kiện từ RabbitMQ và outbox ghi `published_at` | Đạt |
| B5 — bộ lọc trạng thái của Agent Activity | Test HTTP kiểm tham số lặp, chuỗi phân cách bằng dấu phẩy và giá trị sai trả 400 | Đạt |
| AC02, EC02 — khởi động lại | Test đóng instance Nest đang chạy giữa bước, lùi heartbeat trong DB để mô phỏng downtime, boot instance mới, kiểm Interrupted và Recovery giữ checkpoint | Đạt |
| DEC-53 và hủy | Test Waiting for User → Paused → Waiting for User khi prompt còn Open, sau đó hủy và đánh dấu kết quả đến muộn | Đạt |

- `pnpm nx run-many -p @sires/orchestration -t lint typecheck test build --parallel=2` đạt, 34/34 test.
- `check-pid.mjs PID-00046 --result`, `git diff --check` và kiểm tra ranh giới trên thay đổi Lần 4 đều đạt. Kiểm giấy phép toàn worktree chỉ báo hai `.gitignore` sinh ra từ cache Python ngoài phạm vi.

## Lần 5 — 11/12/2026

| Phát hiện QC độc lập | Bằng chứng kiểm hồi quy | Kết quả |
| --- | --- | --- |
| G1 · HIGH — WF-06.E1 | PostgreSQL có checkpoint 1–2 nhất quán và 3–4 không nhất quán. Engine trả checkpoint 2 và cảnh báo trước quyết định. Sau `continue`, Audit Event có cảnh báo và đúng một Agent Run mới nhận bước dở, kể cả khi lệnh được phát lại. Nếu mọi checkpoint đều hỏng, lệnh trả 409 và không giao Run. | Đạt |
| G1 · Monitoring | Hiện cảnh báo và bước sẽ chạy tiếp trước khi xác nhận. Sau xác nhận, cảnh báo hiện trên Workflow Running. | Đạt |
| G2 · MEDIUM — kiến trúc 5.4 | Hai bước trả hai version của cùng ref. Snapshot 1 vẫn giữ ref đầu, snapshot 2 giữ cả hai version theo thứ tự và Recovery đọc lại đúng snapshot. | Đạt |

- Orchestration lint, typecheck, build và test đạt. Vitest chạy **36/36** test trên 6 file, với PostgreSQL và RabbitMQ qua Testcontainers.
- Web lint, typecheck và build đạt. Vitest của Monitoring Workflow và Discover đạt **54/54** test trên 2 file.
- Kiểm hồ sơ PID, chỉ mục và `git diff --check` đạt. Kiểm giấy phép toàn worktree chỉ báo hai `.gitignore` từ cache Python ngoài phạm vi. Checker ranh giới vẫn cảnh báo các luồng trong diff đầy đủ của PR #199.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
