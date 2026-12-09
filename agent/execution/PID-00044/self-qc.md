# PID-00044 — Self-QC của Dev

**Kết luận:** Đạt ở luồng `workspace`. `nx affected` còn đỏ một test của `@sires/web`, ở mã nhánh này không đổi (mục 1).

- **Ticket:** [PID-00044](../../../docs/tickets/issues/PID-00044/index.html) · **Báo cáo:** [report.md](report.md) · **Triển khai:** [implement.md](implement.md)
- **Cập nhật:** 09/12/2026 (Lần 3)

## 1. Lệnh

Chạy trên mã của commit d9e8a07, Node 22.23.3 (`.nvmrc` ghi 24), Docker cục bộ.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx affected -t lint typecheck test build --base=origin/develop` | Mã thoát 1. Một task lỗi: `@sires/web:test`, 724 đạt, 1 lỗi: `src/shell/api.spec.ts › getBlob, getText đọc SVG…` — `expected Blob { size: 74, type: 'image/svg+xml' } to be an instance of Blob`. `apps/web` và `libs` của nhánh giống `origin/develop`. Chạy riêng file đó vẫn lỗi. Chưa chạy được trên checkout develop riêng và chưa chạy bằng Node 24, nên chưa xác nhận nguyên nhân. Các task khác đạt |
| `pnpm nx run @sires/workspace:test` | 12 file, 96 test đạt |
| `node scripts/docs/add-license.mjs --check` | 0 file của ticket thiếu. Lần chạy ngay sau `nx affected` báo 2 file trong `libs/py/sires_common/.pytest_cache/` (cache do pytest sinh, bị gitignore) |
| `node scripts/development/check-tracks.mjs --base origin/develop` | Mã thoát 0: `tracks touched: docs, repo, workspace`. `docs` là DDL tham chiếu và database 4.3, PO cho phép ở H14; `repo` gồm `pnpm-lock.yaml` |
| `helm template infra/helm/sires-service -f apps/workspace/deploy/values.yaml` | Render không lỗi (Helm 3.19.0 trong container; máy không cài helm). `values.yaml` không cần đổi |
| `pnpm local:up`, `pnpm local:migrate workspace`, `pnpm local:services workspace --check` | Đạt: áp 4 migration, `/health` 200. Chạy với `SIRES_LOCAL_PROJECT` riêng, đã xóa volume thử; trước commit d9e8a07 (commit đó chỉ đổi test) |
| `check-ui.mjs`, preview | Không có màn hình |

## 2. AC → test

Kiểm cục bộ với PostgreSQL và RabbitMQ thật (Testcontainers), vai trò database thật; token và sự kiện workflow do test tạo thay gateway, orchestration. Chưa kiểm trên staging (DEC-70). Chỉ phần workspace của từng AC.

| AC | Test | Kết quả |
| --- | --- | --- |
| PID-00044-AC01 | `projects.spec.ts › sửa project Archived, › Research Context của project Archived, › mở lại project Archived` | đạt |
| PID-00044-AC02 | `projects.spec.ts › khôi phục quá hạn và trong hạn` | đạt |
| DATA-STATE-001-AC03 | `projects.spec.ts › khôi phục quá hạn và trong hạn` | đạt |
| PROJ-CRUD-001-AC01 | `projects.spec.ts › tạo project` | đạt |
| PROJ-CRUD-001-AC02 | `projects.spec.ts › thiếu câu hỏi nghiên cứu` | đạt |
| PROJ-CRUD-001-AC03 | `projects.spec.ts › đọc lại sau khi tạo` | đạt |
| PROJ-CRUD-001-AC04 | `projects.spec.ts › token agent không tạo được project` | đạt |
| PROJ-CRUD-002-AC01 | `projects.spec.ts › đổi tên ghi audit` | đạt |
| PROJ-CRUD-002-AC02 | `projects.spec.ts › sửa project Archived` | đạt |
| PROJ-CRUD-003-AC01 | `workflow-replica.spec.ts › Workflow Created hoặc Running chặn lưu trữ` | đạt |
| PROJ-CRUD-003-AC05 | `projects.spec.ts › xóa mềm ẩn project`; `internal.spec.ts › project đã xóa không hiện` | đạt |
| PROJ-CRUD-003-AC06 | `projects.spec.ts › khôi phục sau 10 ngày` | đạt |
| PROJ-CRUD-003-AC08 | `workflow-replica.spec.ts › Workflow Waiting for User chặn xóa` | đạt |
| NFR-RET-002-AC01 | `projects.spec.ts › khôi phục ngay sau khi xóa` | đạt |
| PROJ-CONTEXT-001-AC01 | `projects.spec.ts › Research Context v2 sang v3` | đạt |
| NFR-ISOL-001-AC01 | `projects.spec.ts › project của tài khoản khác` | đạt |
| DATA-IDEMP-001-AC01 | `projects.spec.ts › Idempotency-Key lặp` | đạt |
| WS-CHAT-001-AC01 | `internal.spec.ts › directory không có nội dung` | đạt |
| CTX-ISOLATION-001-AC01 | `internal.spec.ts › bundle project tài khoản khác` | đạt |
| CTX-ISOLATION-001-AC02 | `internal.spec.ts › bundle chỉ của project trong token` | đạt |
| CTX-ASSEMBLY-001-AC01 | `internal.spec.ts › entry có tham chiếu có phiên bản` | đạt |
| WS-SEARCH-001-AC01 | `internal.spec.ts › tìm theo tài khoản` | đạt |
| WS-SEARCH-001-AC02 | `internal.spec.ts › tìm trong project` | đạt |

## 3. Edge case

Test không ghi tên file nằm ở `projects/projects.spec.ts`.

| # | Trạng thái | Cách giải quyết (test) hoặc lưu ý (vì sao, ai xử lý) |
| --- | --- | --- |
| EC01 | cần lưu ý | Lệch → 412 (`› If-Match lệch`). Thiếu → 428 (`› thiếu If-Match trả 428`), hồ sơ ghi 400; chờ PO (report.md mục 6) |
| EC02 | đã giải quyết | `› sửa project Archived`, `› Research Context của project Archived` |
| EC03 | đã giải quyết | `project-rules.spec.ts`; `› chuyển sai trạng thái` |
| EC04 | đã giải quyết | `› xóa mềm ẩn project`; `› project khác tài khoản, đã xóa, version của project khác`; `internal.spec.ts › project đã xóa không hiện` |
| EC05 | đã giải quyết | `› khôi phục quá hạn và trong hạn`, `› đúng mốc purgeAfter là hết hạn` |
| EC06 | đã giải quyết | `› khôi phục quá hạn và trong hạn`; `project-rules.spec.ts` |
| EC07 | đã giải quyết | `› Idempotency-Key lặp` (S02, S04), `› Idempotency-Key của lưu trữ và xóa` |
| EC08 | đã giải quyết | `› lặp mở lại và khôi phục` |
| EC09 | đã giải quyết | `› thiếu câu hỏi nghiên cứu`, `› rollback khi lỗi` |
| EC10 | đã giải quyết | `› tên trùng` |
| EC11 | cần lưu ý | Tạo project, Research Context, mở lại, khôi phục → 403. Lưu trữ, xóa → 401 (`› lưu trữ và xóa với token không phải Researcher qua gateway trả 401`), hồ sơ ghi 403; chờ PO |
| EC12 | đã giải quyết | `› project của tài khoản khác`, `› lệnh vòng đời trên project của tài khoản khác`, `internal.spec.ts › bundle project tài khoản khác` |
| EC13 | đã giải quyết | `internal.spec.ts › bundle chỉ của project trong token`, `› planning đọc được; project Archived đọc được` |
| EC14 | đã giải quyết | `internal.spec.ts › directory không có nội dung`, `› directory accountId khác token` |
| EC15 | đã giải quyết | `internal.spec.ts › tìm theo tài khoản`, `› tìm trong project`, `› tìm không dấu`, `› tham số sai` |
| EC16 | đã giải quyết | `events.spec.ts › routing key và envelope`, `› rollback không để lại outbox`, `› relay chỉ đánh dấu khi broker xác nhận` |
| EC17 | đã giải quyết | `› đổi tên ghi audit`, `› mở lại project Archived`, `› audit xóa và khôi phục cấp tài khoản` |
| EC18 | đã giải quyết | `workflow-replica.spec.ts › prompt Open không chặn lưu trữ` |
| EC19 | đã giải quyết | Năm trạng thái chặn, ba trạng thái không, trùng và cũ đều có test; Workflow vừa tạo: `› chỉ có workflow.created`, `› workflow.created đến muộn` (Lần 3) |
| EC20 | đã giải quyết | `› Research Context v2 sang v3`, `› basedOnVersionId lệch`, `› hai lệnh tạo đồng thời` |
| EC21 | đã giải quyết | `› lastActivityAt sau lệnh ghi`, `› khôi phục sau 10 ngày`, `› Research Context v2 sang v3`; lưu trữ, mở lại, xóa dùng chung hàm ghi, không có test riêng |
| EC22 | đã giải quyết | `› tạo project` |
| EC23 | đã giải quyết | `internal.spec.ts › missingEssentials` |
| EC24 | đã giải quyết | `workflow-replica.spec.ts › thiếu projectId` |
| Mới | đã giải quyết | Ký tự PostgreSQL không lưu được trong chuỗi → 400 (`› thiếu câu hỏi nghiên cứu`); cursor dùng với cách sắp khác → 400 (`› danh sách`); sự kiện workflow thiếu `toState` → bỏ qua (`› thiếu projectId`) |

## 4. Tự kiểm

- [x] Mọi slice đã chạy lệnh ở mục “Kiểm”, kết quả ở trên. Riêng S07 lúc commit 5eea7ee chỉ chạy một phần test nên sót `src/migrate.spec.ts` (còn ghi 3 migration); sửa ở d9e8a07.
- [x] Agent đề xuất, System kiểm soát, Researcher quyết định; thao tác APR chỉ Researcher thực hiện.
- [x] Chuyển trạng thái khớp PRD 18.2; ghi actor ở dòng, sự kiện và Audit Event.
- [x] Context cách ly theo project; dữ liệu trong phạm vi tài khoản và project.
- [x] Gọi model qua Model Gateway: không áp dụng, không gọi model; URL có mật khẩu không in ra log, lỗi.
- [x] Không import mã, không đọc database của service khác; dùng đúng hợp đồng trong `docs/api-design`.
- [x] Sự kiện ghi qua outbox trong cùng giao dịch; bên nghe xử lý trùng không sai.
- [x] Migration là file mới; schema khớp `docs/database/ddl/`; không sửa migration đã có.
- [x] Giao diện: không áp dụng.
- [x] Không sửa file trong điểm dừng, file sinh tự động, thư mục luồng khác; `docs/` chỉ sửa `ddl/workspace.sql` và hai chỗ ở database 4.3 (H14).
- [x] Không làm việc ngoài phạm vi.
- [x] Không còn mã gỡ lỗi, TODO không có chủ; test mới có tên theo AC, EC.
- [x] Đã tự chạy `spec-converge-skill` trên ticket này (mục 5); không còn khoảng trống CRITICAL, HIGH.

## 5. Tự đối chiếu (spec-converge-skill, DEC-58)

| G | Loại | Mức | Mô tả | Bằng chứng (file:dòng, lệnh) | Đã xử lý |
| --- | --- | --- | --- | --- | --- |
| G1 | partial | HIGH | Test khôi phục (PROJ-CRUD-003-AC06, NFR-RET-002-AC01) chưa kiểm Conversation và mọi version Research Context còn nguyên | `projects.spec.ts` trước d9e8a07 | Đã thêm ở d9e8a07 |
| G2 | partial | HIGH | `src/migrate.spec.ts` lỗi 2 test sau khi thêm migration 0003 | `nx affected` lần 1 | Đã sửa ở d9e8a07 |
| G3 | contradicts | MEDIUM | Thiếu `If-Match` trả 428, EC01 ghi 400; mã theo hợp đồng | `projects/projects.service.ts:165` | Để PO quyết; làm tạm theo sires-lead |
| G4 | contradicts | MEDIUM | Lưu trữ, xóa với token sai loại trả 401, EC11 ghi 403; mã theo guard của platform | `projects/projects.controller.ts:79`, `:90` | Để PO quyết; làm tạm theo sires-lead |
| G5 | partial | MEDIUM | Workflow vừa tạo chưa có trong bản sao vì chỉ nghe `workflow.status_changed` | `workflow-replica/workflow-replica.ts:20` | PO xếp HIGH ở PR #187; đã sửa ở Lần 3 |
| G6 | contradicts | LOW | S02, O7 nêu `IdempotencyModule`; mã dùng `runIdempotent` | `projects/projects.service.ts:335` | Giữ; lý do ở implement.md mục 3 |

## Lần 2 — 08/12/2026

Người chạy: Dev T1xNTH. Kiểm phần sửa theo QC của phiên w4 (PC-05 P37), trên `5f1a926` (mã sửa `be78bc1`, đã merge `origin/develop` `bfa1720`), Node 22.23.3. Mã G dưới đây là của QC.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx run @sires/workspace:test --skip-nx-cache` | 12 file, 101 test đạt |
| `pnpm nx run-many -t lint typecheck build -p @sires/workspace --skip-nx-cache` | Đạt |
| `pnpm nx run @sires/contracts:check-drift --skip-nx-cache` | Đạt |
| `node scripts/development/check-tracks.mjs --base origin/develop` | Mã thoát 0: `tracks touched: docs, repo, workspace` |
| `node scripts/docs/add-license.mjs --check` | Ngay sau `check-drift` báo 3 file `.mypy_cache/.gitignore` (cache do mypy sinh, bị gitignore); xóa cache rồi chạy lại: 0 file thiếu |

Không chạy lại `nx affected`, `helm template`, smoke cục bộ: lần sửa chỉ đổi handler của bản sao và test.

| QC | Mức | Kiểm | Đã thấy test lỗi khi nào |
| --- | --- | --- | --- |
| G1 | LOW | `workflow-replica.spec.ts › toState lạ … bị bỏ qua, bản sao giữ Running` (5 ca: `Weird`, rỗng, `running`, `toString`, `Running` kèm U+0000); sau giá trị lạ lưu trữ vẫn `409` | Trước khi sửa: cả 5 ca lỗi |
| G2 | LOW | Không có test: không sửa mã, report.md Còn mở 4 | — |
| G3 | LOW | Không đổi mã, report.md Còn mở 5 | — |

## Lần 3 — 09/12/2026

Người chạy: Dev T1xNTH. Kiểm phần sửa theo QC của PO ở PR #187 (PC-05 P37), Node 22.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx run-many -t lint typecheck build test -p @sires/workspace --skip-nx-cache` | Thoát 0; 12 file, 103 test đạt |

| QC | Kiểm | Đã thấy test lỗi khi nào |
| --- | --- | --- |
| PO, HIGH | `workflow-replica.spec.ts › chỉ có workflow.created: chặn cả lưu trữ và xóa`; `› workflow.created đến muộn: bản sao giữ trạng thái mới hơn` (Running → 409, Succeeded → 200); `› thiếu projectId` thêm sự kiện tạo | Trước khi sửa: cả ba ca lỗi |
| w4, LOW | Ca đầu phát version 3 và so version trong bản sao | Theo w4: handler ghi cứng version 1 vẫn xanh với test trước đó; chưa chạy lại đột biến này |

**Smoke với cấu hình triển khai** (phiên w2, tại `5aacef6e`; sau đó chỉ đổi test, README, báo cáo):

- Image build bằng `infra/docker/node/Dockerfile`; chart render bằng Helm 3.19.0: Deployment và Job migration lấy biến qua `envFrom` từ Secret được truyền tên.
- Chạy hai bản của image với PostgreSQL, RabbitMQ thật, env-file chỉ có bốn biến bắt buộc. Bỏ từng biến, gồm `RABBITMQ_URL` → thoát 1, nêu đúng tên biến. Migration lần 1 áp 4, lần 2 áp 0.
- `/health` 200; `workspace.events` bind `workflow.created`, `workflow.status_changed.*`. Phát `workflow.created` → lưu trữ và xóa `409 active_workflow_exists`; phát Cancelled → lưu trữ, xóa `200`.
- Sai mật khẩu RabbitMQ: service vẫn lên, `/health` 200, log cảnh báo và thử lại (PID-00002 G5); đã ghi ở README.

Chưa kiểm: Secret thật, cluster, staging (DEC-70), sự kiện do orchestration thật phát (PID-00046 chưa có mã). Không chạy lại `nx affected` trên máy; CI của PR chạy.

## Lần 4 — 09/12/2026

PO chốt bổ sung cơ chế nghe `workflow.created` (QC PR #187: "Sự kiện tạo thiếu projectId bị bỏ qua, Workflow đó chưa chặn được").

| Nguồn | Mức | Phát hiện | Xử lý |
| --- | --- | --- | --- |
| PO | — | `workflow.created` thiếu `projectId` bị bỏ qua, Workflow đó chưa chặn lưu trữ, xóa | Ghi `Created` với `project_id` = UUID nil; cổng đếm cả Workflow chưa biết project của tài khoản; `workflow.status_changed` đầu tiên ghi project thật. Không đổi DDL |

Lệnh và kết quả:

- `npx tsc --noEmit -p tsconfig.json` (apps/workspace): thoát 0.
- `npx vitest run src/workflow-replica`: 15/15 đạt, có hai ca mới `› workflow.created thiếu projectId: chặn mọi project của tài khoản tới khi biết project`, `› workflow.created thiếu projectId rồi kết thúc: thôi chặn`; ca `› thiếu projectId (EC24)` chỉ còn `workflow.status_changed`.
- `npx vitest run` (apps/workspace): 12 file, 105/105 đạt.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
