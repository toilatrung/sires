# PID-00044 — Báo cáo thực thi

**Trạng thái:** Xong — chờ QC

- **Ticket:** [PID-00044](../../../docs/tickets/issues/PID-00044/index.html) · **Luồng:** `workspace` · **Giai đoạn:** PH-02
- **Nhánh:** `workspace/pid-00044-project-lifecycle` (từ `develop` 0ac99ed) · **PR:** [#187](https://github.com/toilatrung/sires/pull/187)
- **Cập nhật:** 09/12/2026 (Lần 3)
- **Triển khai:** [implement.md](implement.md) · **Self-QC:** [self-qc.md](self-qc.md)

## 1. Tóm tắt

- Slice: 7/7 xong. Bị chặn: không có.
- AC: 23/23 đạt phần workspace, kiểm cục bộ (staging hoãn, DEC-70). Edge case: 22/24 đã giải quyết; 2 cần lưu ý (EC01, EC11, mục 6).
- `nx affected` còn đỏ một test của `@sires/web`, ở mã nhánh này không đổi ([self-qc.md](self-qc.md) mục 1).
- Yêu cầu thêm: 0.

## 2. Trạng thái công việc

Đường dẫn rút gọn tính từ `apps/workspace/`.

| Slice | Mục tiêu | Trạng thái | File tạo / sửa |
| --- | --- | --- | --- |
| S01 | Quy tắc vòng đời, Research Context, khai báo Drizzle, cổng kiểm Workflow hoạt động | Xong (cfeae05) | tạo: `src/projects/project-rules.ts`, `project-rules.spec.ts`, `active-workflows.ts`; sửa: `src/db/schema.ts` |
| S02 | Tạo (nguyên tử), xem, sửa, liệt kê project | Xong (4552209) | tạo: `src/projects/` `projects.{module,controller,service,spec,testkit}.ts`, `project-{input,view,events}.ts`, `caller.ts`, `clock.ts`, `problem.filter.ts`; sửa: `src/app.module.ts`, `package.json`, `pnpm-lock.yaml` |
| S03 | Lưu trữ, mở lại, xóa mềm, khôi phục, danh sách đã xóa, hook vòng đời | Xong (d24d43f) | tạo: `src/projects/lifecycle-hook.ts`; sửa: file của S02 |
| S04 | Research Context có phiên bản | Xong (7188865) | sửa: file của S02 |
| S05 | Context bundle, danh bạ project, tìm project | Xong (ff3ef1e) | tạo: `src/projects/internal.controller.ts`, `internal-projects.service.ts`, `internal.spec.ts`; sửa: file của S01, S02 |
| S06 | Relay outbox, cấu hình, README, values.yaml, smoke cục bộ | Xong (1ef75d4) | tạo: `src/config/messaging.config.ts`, `src/projects/events.spec.ts`; sửa: `src/app.module.ts`, `src/app.module.spec.ts`, `README.md`; `deploy/values.yaml` không cần đổi |
| S07 | Bản sao trạng thái workflow; DDL tham chiếu, database 4.3, migration; chặn lưu trữ và xóa | Xong (5eea7ee, test sửa ở d9e8a07) | tạo: `src/workflow-replica/`, `migrations/0003_workflow_replica.sql`, `migrations/meta/0003_snapshot.json`; sửa: `migrations/meta/_journal.json`, `src/app.module.ts`, `src/db/`, `src/migrate.spec.ts`, `README.md`, `docs/database/ddl/workspace.sql`, `docs/database/sections/04-identity-gateway-workspace.html` (hai chỗ ở mục 4.3) |

## 3. Kết quả

- 14 operation chạy theo hợp đồng: 11 công khai ở `/projects…`, 3 nội bộ ở `/internal/…`.
- `project.lifecycle_changed.<change>`, `research_context.versioned` và Audit Event tới exchange `sires.events` qua outbox.
- Lưu trữ và xóa bị chặn bằng `409 active_workflow_exists` theo `replica.workflow_state`, cập nhật từ `workflow.created` và `workflow.status_changed`.
- Service cần thêm biến `RABBITMQ_URL`; thiếu thì không khởi động.

## 4. Việc còn lại

Không có trong phạm vi. Các điểm Còn mở ở mục 6 chờ PO.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- **Đề xuất cho PO:** sửa câu chữ EC01, EC11 của hồ sơ theo hợp đồng nếu đồng ý điểm 1, 2 dưới đây; khai `400`, `428` cho `updateProject` trong `paths/07-workspace-and-project.yaml`. Database 3.5 (bảng các bản sao `replica.*`) và nhật ký `docs/docs_context.md` chưa có `replica.workflow_state`: S07 chỉ cho sửa hai chỗ ở 4.3 nên Dev không sửa.
- **Yêu cầu hợp đồng:** không có yêu cầu chặn; xem điểm 3.
- **Còn mở** (điểm 1, 2 làm tạm theo hướng của sires-lead, PO chưa xác nhận):
  1. Thiếu `If-Match` ở `updateProject` — lệch câu chữ hồ sơ, theo hợp đồng, chờ PO xác nhận. Hồ sơ (S02, EC01) ghi `400 validation_failed`; hợp đồng (`components/responses.yaml#/PreconditionRequired`, PO 11/11/2026) và `@sires/platform` là `428 precondition_required`. Mã đang trả 428; test riêng `› thiếu If-Match trả 428`.
  2. Token không phải Researcher do gateway ký ở `archiveProject`, `deleteProject` (`x-apr`) — lệch câu chữ hồ sơ, chờ PO xác nhận. Hồ sơ (S03, EC11) ghi `403 caller_not_allowed`; PID-00003 H4 (PO 11/11/2026), guard `@ApprovalEndpoint` và PID-00049 EC09 là `401 invalid_service_token`. Mã đang trả 401; test riêng `› lưu trữ và xóa với token không phải Researcher qua gateway trả 401`.
  3. Workflow ở Created: đã sửa mã theo QC của PO (Lần 3). PO chốt 09/12/2026: Dev bổ sung cơ chế nghe `workflow.created` và ghi ở execution; PO cập nhật hợp đồng, tài liệu sau rồi QC lại.
  4. Đua giữa lưu trữ, xóa và sự kiện workflow đang xử lý: `archive`, `softDelete` (`projects/projects.service.ts:184`, `:201`) đọc bản sao trong giao dịch của mình, nên không thấy trạng thái mà consumer chưa commit. Workflow vừa chuyển sang đang hoạt động đúng lúc đó thì project vẫn lưu trữ hay xóa được. Đây là hệ quả của H1 (workspace không gọi orchestration, chỉ giữ bản sao cập nhật sau); không sửa mã (QC G2).
  5. Idempotency-Key: mã dùng `runIdempotent` thay cho `IdempotencyModule` mà S02, O7 nêu, vì lưu trữ và xóa không có body nên phải băm cả `projectId`; chờ PO xác nhận (QC G3).
- **Bước tiếp theo:** sires-lead push, mở PR; PO trả lời các điểm Còn mở.
- **Tài liệu đi kèm:** không có.

## Lần 2 — 08/12/2026

Sửa theo QC của phiên w4 trên `5e966e1` (đạt; 0 CRITICAL, HIGH, MEDIUM; 3 LOW; PC-05 P37). Mã sửa ở `be78bc1`; đã merge `origin/develop` `bfa1720` vào nhánh ở `5f1a926`, không xung đột.

| QC | Mức | Phát hiện | Xử lý |
| --- | --- | --- | --- |
| G1 | LOW | `toState` lạ được ghi vào bản sao, làm lưu trữ trả `200` thay vì `409`; `toState` có U+0000 làm message giao lại liên tục | Đã sửa ở `src/workflow-replica/workflow-replica.ts`: chỉ nhận trạng thái Workflow của hợp đồng; giá trị lạ thì log định danh, bỏ qua, giữ bản sao cũ |
| G2 | LOW | Đua giữa lưu trữ, xóa và giao dịch consumer chưa commit | Không sửa mã, ghi Còn mở 4 |
| G3 | LOW | Dùng `runIdempotent` thay `IdempotencyModule` | Giữ, ghi Còn mở 5 |

## Lần 3 — 09/12/2026

Sửa theo QC độc lập của PO ở PR #187 (08/12/2026; 1 HIGH). Mã sửa ở `2a30b3ba`; đã merge `origin/develop` `c475651a`. Phiên w4 QC bản sửa tại `5aacef6e`: đạt, 2 LOW, đã xử lý.

| QC | Mức | Phát hiện | Xử lý |
| --- | --- | --- | --- |
| PO | HIGH | Workflow `Created` chưa chặn lưu trữ, xóa mềm: workspace không nghe `workflow.created` (S07, EC19) | Thêm `workflowCreatedHandler`: ghi `Created` theo `aggregate.version`; đến muộn thì bản sao giữ trạng thái mới hơn; thiếu `projectId` thì bỏ qua như EC24 |
| PO | — | Xác nhận Secret của Workspace có `RABBITMQ_URL`, chạy smoke với cấu hình triển khai | Smoke image thật đạt ([self-qc.md](self-qc.md) Lần 3). Secret thật nằm ngoài repo, chưa có môi trường nên **chưa xác nhận được** |
| w4 | LOW | Test luôn phát `workflow.created` version 1 | Một ca phát version 3 |
| w4 | LOW | Báo cáo chưa theo bản sửa | Cập nhật ở lần này |

**PO chốt 09/12/2026:** workspace bổ sung cơ chế nghe `workflow.created`. Dev cập nhật mã và ghi vào execution. PO chốt, cập nhật tài liệu và hợp đồng sau, rồi QC lại.

Cơ chế nghe (mã ở commit này):

- Queue `workspace.events` (consumer duy nhất của workspace) bind thêm routing key `workflow.created` cạnh `workflow.status_changed.*`.
- `workflowCreatedHandler` (`apps/workspace/src/workflow-replica/workflow-replica.ts:47`) ghi `replica.workflow_state` với trạng thái `Created`, `source_version` = `aggregate.version`. Inbox bỏ message trùng theo id. Bản có version không lớn hơn bản đang giữ bị bỏ, nên sự kiện tạo đến sau `workflow.status_changed` không ghi đè.
- Envelope thiếu `projectId`: vẫn ghi `Created`, với `project_id` = UUID nil (`UNKNOWN_PROJECT_ID`, `:32`), log cảnh báo chỉ có `event_id`, `workflow_id`. Cổng `replicaActiveWorkflows` (`:75`) đếm Workflow hoạt động của project cộng Workflow chưa biết project của cùng tài khoản (RLS), nên **mọi project của tài khoản bị chặn** lưu trữ, xóa và `summary.activeWorkflows` tính cả Workflow đó. `workflow.status_changed` đầu tiên (bắt buộc có `projectId`, PC-08) ghi project thật: từ đó chỉ project của Workflow bị chặn; Workflow kết thúc thì thôi chặn. Tài khoản khác không bị ảnh hưởng.
- Đánh đổi: chặn thừa project khác của tài khoản trong khoảng từ `workflow.created` tới `workflow.status_changed` đầu tiên; Workflow thiếu `projectId` mà kẹt ở `Created` thì chặn cả tài khoản tới khi kết thúc. Chọn chặn thừa thay cho bỏ lọt (EC19).
- Không đổi bảng, migration hay DDL: cột `project_id` vẫn `NOT NULL`, UUID nil không trùng id project nào. Nếu PO muốn cột cho phép `NULL` thì cần sửa DDL tham chiếu trước, Dev viết migration theo.

**Cần PO** (cập nhật tài liệu theo quyết định trên; 10/12/2026 PO cho Dev tự cập nhật mục 1, 2):

1. **Đã làm ở PR #198 (10/12/2026).** Hợp đồng `docs/api-design/events/asyncapi.yaml`, `workflow.created`: thêm `workspace` vào `x-consumers`; thêm `required: [projectId]` ở envelope như `workflow.status_changed`; khi đó trường hợp chặn cả tài khoản ở trên không còn xảy ra. Dev không sửa hợp đồng (OQ-103).
2. **Đã làm (10/12/2026):** hồ sơ PID-00044 ở PR #198; database 4.3 và chú thích `workspace.sql` ở PR này. Hồ sơ S07, EC19, EC24, database 4.3 và chú thích ở `docs/database/ddl/workspace.sql` mới nêu `workflow.status_changed`; cần thêm `workflow.created` và cách chặn khi thiếu `projectId` ở trên.
3. Hồ sơ EC01 (`428`), EC11 (`401`) đồng bộ theo mã như PO đã nêu.
4. Khi triển khai: Secret của Deployment phải có `DATABASE_APP_URL`, `DATABASE_SYSTEM_URL`, `RABBITMQ_URL`, `SERVICE_AUTH_PUBLIC_KEYS` (nên có `LOG_ACCOUNT_HASH_KEY`); Secret của Job migration có `DATABASE_MIGRATOR_URL`. Phải truyền `secretName` và `migration.secretName`: mặc định của chart là rỗng.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
