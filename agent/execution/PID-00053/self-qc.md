# PID-00053 — Self-QC của Dev

**Kết luận:** Đạt trong phạm vi xây dựng và kiểm với stub research

- **Báo cáo** [report.md](report.md)
- **Triển khai** [implement.md](implement.md)
- **Cập nhật** 08/12/2026

## 1. Lệnh

| Lệnh | Kết quả |
| --- | --- |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00053` | Đủ hồ sơ, 0 cảnh báo |
| `pnpm nx run-many -t lint typecheck test build -p @sires/manuscript` | Đạt. 41 test trong 11 file |
| `pnpm --filter @sires/manuscript test src/app.module.spec.ts` | 3 test đạt, gồm Fastify với merge patch, JSON lớn và phản hồi 413 |
| `pnpm nx affected -t lint typecheck test build --base=origin/develop` | Lượt 05/12 bị gián đoạn trước khi có kết quả tổng hợp. Xem lần 2 |
| `node scripts/development/check-tracks.mjs --stdin` trên file của PID | Mã ứng dụng trong manuscript. Hai file DDL và mục 8.4 được PO cho phép. Lockfile đổi do dependency MinIO |
| `node scripts/docs/add-license.mjs --check` | Scanner toàn repo báo 16 file cache và đầu ra Playwright. Đã kiểm trực tiếp header của file thuộc PID |
| `git diff --check` | Đạt |

## 2. AC → test

| AC | Bằng chứng | Kết quả |
| --- | --- | --- |
| PID-00053-AC01 | `revisions.spec.ts` kiểm file và tree của Default, actor và revision 1 | Đạt |
| PID-00053-AC02 | `revisions.spec.ts` kiểm hai commit đồng thời và lỗi khi base cũ | Đạt |
| PID-00053-AC03 | `manual-submission.spec.ts` kiểm một add và một modify trong cùng revision, từ chối cả lần nộp khi hash lệch | Đạt |
| MS-INIT-001-AC01 | `revisions.spec.ts` kiểm cấu trúc mặc định, mainFile, compiler và bibliography | Đạt phần thuộc PID |
| MS-INIT-001-AC02 | `revisions.spec.ts` và `templates.spec.ts` kiểm Blank | Đạt |
| MS-INIT-001-AC03 | `revisions.spec.ts` kiểm khởi tạo lại với khóa khác | Đạt |
| MS-TEMPLATE-001-AC01 | `templates.spec.ts` đối chiếu article, gói LaTeX, file section và plainnat | Đạt phần thuộc PID |
| MS-EDITOR-001-AC02 | `revisions.spec.ts` kiểm actor, nguồn và phân trang revision mới nhất | Đạt |
| MS-EDITOR-001-AC03 | `revisions.spec.ts` kiểm từ chối path thoát ra ngoài | Đạt |
| MS-REVISION-001-AC01 | `revisions.spec.ts` khôi phục tree revision 3 và tiếp tục đọc được revision 4 | Đạt |
| MS-AIWRITE-001-AC01 | `context-bundle.spec.ts` gọi bundle và kiểm audit/outbox trước và sau | Đạt phần thuộc PID |
| CTX-ASSEMBLY-001-AC01 | `context-bundle.spec.ts` kiểm revisionId và tham chiếu có version | Đạt phần thuộc PID |

## 3. Edge case

| Mã | Bằng chứng kiểm thử và đối chiếu |
| --- | --- |
| EC01, EC02, EC03, EC04 | `revisions.spec.ts` kiểm khởi tạo lại, replay, khóa tái sử dụng, replica thiếu, Deleted, Archived. `manual-submission.spec.ts` kiểm replay khi planning gọi |
| EC05, EC06, EC07, EC08, EC09, EC10 | `revisions.spec.ts` kiểm đường dẫn, file đã tồn tại, file hệ thống, base và nguồn nội dung. Validation các đường dẫn trong cùng lệnh nằm ở `revision-input.ts` |
| EC11, EC12, EC13, EC14 | `revisions.spec.ts` kiểm rename, restore, xóa mềm và Blank rỗng. Restore chỉ truy vấn revision thuộc manuscript hiện hành. Delete ghi audit APR-08 |
| EC15, EC16, EC17 | `revisions.spec.ts` và `file-upload.spec.ts` kiểm nội dung văn bản, nhị phân và nội dung theo revision cũ. Truy vấn file và revision đi qua RLS và phạm vi manuscript |
| EC18, EC19, EC20 | `revisions.spec.ts` kiểm 428, 412, compiler, mainFile và row version tăng. Xóa mainFile giữ cấu hình cũ |
| EC21, EC22, EC23 | `context-bundle.spec.ts` và `manual-submission.spec.ts` kiểm caller, đường dẫn, version và Reference Trusted. Guard của platform xử lý token sai hoặc hết hạn |
| EC24 | `project-lifecycle.consumer.spec.ts` kiểm version đến muộn, bản trùng, deleted/restored và inbox trên RabbitMQ |
| EC25, EC26, EC27 | `manual-submission.spec.ts` kiểm hash, project chưa có Manuscript, submittedBy và nguồn file |
| EC28, EC29, EC30 | `blob-store.spec.ts` và `file-upload.spec.ts` kiểm byte, ghi trùng, lỗi storage, hash sai, 404 và 503 từ stub |
| EC31 | `revisions.spec.ts` tiêm lỗi INSERT event sau audit và đối chiếu rollback của init và commit |

## 4. Tự kiểm

- [x] Hai migration tiến khớp DDL tham chiếu và không sửa migration cũ.
- [x] Các route giới hạn caller, tài khoản và project. Task Manual ghi actor đã nộp.
- [x] Các thao tác cập nhật dùng giao dịch và ghi sự kiện qua outbox.
- [x] File mã ngoài manuscript chỉ gồm lockfile cho dependency đã có trong catalog. Hai thay đổi tài liệu database theo H6 và PC-09 B3.
- [x] Các test của ticket dùng PostgreSQL, MinIO, RabbitMQ và stub research với token service.

## 5. Tự đối chiếu

| Mã | Loại | Mức | Bằng chứng và xử lý |
| --- | --- | --- | --- |
| G1 | partial | HIGH đã xử lý | Test HTTP ban đầu phát hiện Drizzle không nhận object thiếu prototype cho cây revision. Đã chuyển cây sang object JSON thường khi ghi. Integration test đạt |
| G2 | partial | MEDIUM đã xử lý | Thêm kiểm thật Fastify cho merge patch và giới hạn thân JSON, tách hàm đăng ký cấu hình để dùng cùng mã với điểm vào service |
| G3 | partial | MEDIUM theo kế hoạch | S10 kiểm với stub theo PC-09 B4. Kiểm hội tụ với research thật khi PID-00106 có endpoint |

## Lần 2 — 06/12/2026

- `origin/develop` vẫn ở `0ac99ed`. Kiểm lại hồ sơ với `check-pid.mjs PID-00053 --result` đạt 0 cảnh báo và `git diff --check` đạt.
- `@sires/manuscript:test` đạt **42/42 test trong 11 file** trong lượt chạy lại.
- Lint, typecheck và build của `@sires/manuscript` đạt trong lượt kiểm riêng ngày 06/12.
- `nx affected` dừng ở `knowledge:test` khi Docker tại `localhost:2375` hết thời gian chờ khởi động container. Log cục bộ ở `.nx/pid00053-affected-20261206.log`.
- Ca Knowledge `test_rls_blocks_cross_account` đạt khi dùng `127.0.0.1:2375`. Lượt Nx với địa chỉ IPv4 sau đó dừng ở SPK-08 của `agent-core:test` do thư mục tạm ở ổ `C:` còn repo ở ổ `D:`.
- Lượt cuối dùng Docker IPv4 và thư mục tạm trên `D:` qua biến môi trường của riêng tiến trình test. **`nx affected -t lint typecheck test build --base=origin/develop` đạt trên 21 project.** Knowledge đạt 38 test và 2 ca skip. Agent Core đạt 21 test. Log cục bộ ở `.nx/pid00053-affected-final-20261206.log`.

## Lần 3 — 07/12/2026

- CI của PR #182 chặn `cross-spawn` 7.1.0 theo CVE-2026-137197. Job tổng hợp `build` kế thừa kết quả lỗi của `dependencies`.
- Nâng override hiện có lên 7.1.1 trong `pnpm-workspace.yaml` và tạo lại lockfile. Trivy 0.76.0 quét hai lockfile và script `dependency-policy.mjs` trả mã 0 sau bản vá.

## Lần 4 — 08/12/2026

Người làm: phiên do PO `toilatrung` giao, làm thay assignee `Vietanhhhhhh2003`, để xử lý kết luận QC “Chưa đạt” ngày 07/12 trên PR #182.

- **Phát hiện QC:** S05, S09 theo H9 giới hạn từng file, nhưng `manuscript-http.ts` đặt `bodyLimit` cho cả thân (6 lần giới hạn một file cộng 64 KiB). Lô 11 file đều dưới ngưỡng nhận 413 từ Fastify trước khi vào handler.
- **Sửa:** hai route nhận nội dung file đặt `bodyLimit` bằng trần kỹ thuật của bộ đọc JSON (`buffer.constants.MAX_STRING_LENGTH`). `RevisionsService.commit` đo byte UTF-8 của từng `content` ngay sau khi đọc `Idempotency-Key`, trước khi ghi blob hay mở giao dịch: một file vượt thì cả lần gửi trả `413 payload_too_large` và không ghi gì, đúng thứ tự ở spec S05 (kiểm thay đổi, ghi blob, rồi giao dịch). `main.ts` không còn truyền giới hạn file vào cấu hình HTTP; `BlobStore` vẫn đọc `MANUSCRIPT_MAX_FILE_BYTES` khi tạo app và dừng nếu thiếu.
- **Test mới:** `app.module.spec.ts › Fastify đọc merge patch và giới hạn từng file, không giới hạn cả lô` chạy qua `createServiceApp` và `configureManuscriptHttp` cho cả `commitManuscriptChanges` và `createRevisionFromManualSubmission`: lô 11 file 200.000 byte (thân lớn hơn ngưỡng cũ) vào tới handler; một file vượt một byte (ký tự hai byte UTF-8) trả 413. `revisions.spec.ts › commit quá cỡ trong lô nhiều file` và `manual-submission.spec.ts › nộp lô nhiều file` kiểm với PostgreSQL và MinIO: lô 11 file 1.024 byte tạo một revision 11 thay đổi; lô có một file 1.025 byte trả 413, revision hiện hành và số blob của tài khoản không đổi.
- **Kiểm ngược:** đặt tạm `bodyLimit` về công thức cũ thì test Fastify lỗi `expected 413 to be 400` ở route commit, đúng lỗi QC báo. Đã trả mã về bản sửa.
- **cross-spawn:** PR #184 đã vào `develop`. Merge `origin/develop` vào nhánh; PR không còn đổi `pnpm-workspace.yaml`, `pnpm-lock.yaml` chỉ còn 3 dòng của MinIO.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx run-many -t lint typecheck build -p @sires/manuscript` | Đạt (sau khi build `@sires/contracts`, `@sires/platform`, `@sires/testing`; `contracts:generate-python` không chạy được trên máy Windows do Smart App Control, nên sinh `--ts-only`) |
| `pnpm exec vitest run` trong `apps/manuscript` (Docker qua `127.0.0.1:2375`) | **44/44 test trong 11 file đạt** |
| `node scripts/development/check-tracks.mjs --stdin` trên file của PR so với `origin/develop` | `docs`, `manuscript`, `repo` như các lần trước: DDL và mục database 8.4 theo H6 và PC-09 B3, lockfile của MinIO |
| `node scripts/docs/add-license.mjs --check` | 0 file thiếu thông báo giấy phép |
| `node scripts/docs/update-index.mjs --check` | Khớp |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00053 --result` | Đủ, 0 cảnh báo |
| `git diff --check` | Đạt |
| `nx affected` toàn repo | Không chạy lại trên máy; mã đổi chỉ trong `apps/manuscript`, CI của PR chạy lại |

| G | Loại | Mức | Mô tả | Bằng chứng | Đã xử lý |
| --- | --- | --- | --- | --- | --- |
| G4 | contradicts | HIGH đã xử lý | Giới hạn tổng thân chặn lô nhiều file dưới ngưỡng, trái H9 và hợp đồng | `manuscript-http.ts`, `revisions.service.ts`; ba test ở trên | Sửa ở lần này |
| G5 | partial | LOW cần PO | Hợp đồng không giới hạn lô; còn trần kỹ thuật 536.870.888 byte của thân JSON, lô từ 11 file 50 MiB trở lên nhận 413 | `manuscript-http.ts` | Ghi ở `report.md` mục 6 để PO quyết có giới hạn lô trong hợp đồng hay không |

## Lần 5 — 08/12/2026

Sửa theo hai phát hiện QC độc lập của PR #182 tại `ff89ac7`.

| QC | Cách xử lý | Bằng chứng kiểm hồi quy |
| --- | --- | --- |
| G1 · CRITICAL | Context bundle yêu cầu Agent Run có đúng project và `manuscript_file` trong `agentScope.read`. Kiểm tài khoản theo RLS. Ghi sự kiện từ chối trong tài khoản của token trước khi trả 404. | `context-bundle.spec.ts` kiểm bundle có nội dung khi đúng quyền, 404 khi token ngoài phạm vi và audit theo tài khoản. |
| G2 · HIGH | Consumer luôn cập nhật `deleted_at`, kể cả khi version mới nhất là `archived` và `restored` đến sau. Phiên bản xóa cũ bị bỏ. | `project-lifecycle.consumer.spec.ts` kiểm dấu xóa được xóa khi `archived` đến trước `restored`, rồi kiểm sự kiện `deleted` cũ đến sau khi mở lại. |

| Lệnh | Kết quả |
| --- | --- |
| `pnpm --filter @sires/manuscript run test --reporter=dot` | 45/45 test trong 11 file đạt, gồm ca Agent Run và EC24 trên PostgreSQL. |
| `pnpm exec nx run-many -t lint typecheck build -p @sires/manuscript --excludeTaskDependencies --skip-nx-cache` | Đạt sau khi sinh contract TypeScript và build Contracts, Testing, Platform. |
| `nx affected -t lint typecheck test build --files=… --excludeTaskDependencies --skip-nx-cache` | Project chịu ảnh hưởng là `@sires/manuscript`. Cả bốn target đạt, gồm 45/45 test trên bản sửa cuối. |
| `git diff --check`, `check-tracks.mjs --stdin` và `add-license.mjs --check` | Sạch khoảng trắng, các luồng `manuscript` và `repo`, 0 file thiếu thông báo giấy phép. |

S10 tiếp tục kiểm bằng research stub theo PC-09 B4. Lượt hội tụ với endpoint research thật thuộc PID-00106.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
