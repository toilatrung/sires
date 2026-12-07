# PID-00053 — Self-QC của Dev

**Kết luận:** Đạt trong phạm vi xây dựng và kiểm với stub research

- **Báo cáo** [report.md](report.md)
- **Triển khai** [implement.md](implement.md)
- **Cập nhật** 05/12/2026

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

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
