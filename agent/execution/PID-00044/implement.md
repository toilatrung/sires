# PID-00044 — Triển khai

- **Ticket:** [PID-00044](../../../docs/tickets/issues/PID-00044/index.html) · **Báo cáo:** [report.md](report.md)
- **Cập nhật:** 07/12/2026

File này mô tả mã **đang thật sự chạy**, đọc từ mã sau khi làm. Đường dẫn rút gọn tính từ `apps/workspace/src/`.

## 1. Luồng đã triển khai

**Lệnh ghi của Researcher** (tạo, sửa, lưu trữ, mở lại, xóa, khôi phục, Research Context mới):

1. Route ở `projects/projects.controller.ts:43` trở đi; guard toàn cục kiểm token, `researcherCaller` (`projects/caller.ts:17`) chỉ nhận Researcher do gateway ký; `archiveProject`, `deleteProject` có thêm `@ApprovalEndpoint`.
2. Kiểm đầu vào bằng Zod (`projects/project-input.ts:99`), rồi mở một giao dịch `_app` của tài khoản; lệnh có `Idempotency-Key` đi qua `idempotent` (`projects/projects.service.ts:335`).
3. Khóa dòng project (`projects/projects.service.ts:359`), áp quy tắc thuần (`projects/project-rules.ts:47`–`:79`), hỏi cổng Workflow hoạt động khi lưu trữ và xóa (`projects/projects.service.ts:290`).
4. Cập nhật dòng, gọi hook vòng đời (nếu có), ghi sự kiện và Audit Event vào outbox trong cùng giao dịch (`projects/projects.service.ts:295`, `projects/project-events.ts`).
5. `OutboxRelay` chạy trong `app.module.ts:40` phát lên `sires.events`.

**Đọc nội bộ:** `projects/internal.controller.ts` → `projects/internal-projects.service.ts` (`:44` context bundle, `:66` danh bạ, `:88` tìm kiếm). Truy cập ngoài phạm vi token commit Audit Event `*.access_denied` rồi mới trả 404 (bundle) hay danh sách rỗng (danh bạ).

**Bản sao workflow:** `workflow.created`, `workflow.status_changed.*` → `EventConsumer` (`workflow-replica/workflow-replica.module.ts:26`) → `workflowCreatedHandler` (`workflow-replica/workflow-replica.ts:47`, ghi Created), `workflowStatusHandler` (`:61`, ghi `toState`) → `replica.workflow_state` → cổng `replicaActiveWorkflows` (`:75`) cho lưu trữ, xóa và `summary.activeWorkflows`.

## 2. Hàm, thuật toán, class ảnh hưởng cao

| Thành phần | Loại | Vị trí | Làm gì | Vì sao ảnh hưởng cao | Giữ bất biến gì | Test |
| --- | --- | --- | --- | --- | --- | --- |
| `ProjectsService.create` | hàm | `projects/projects.service.ts:113` | Tạo project, Research Context v1, Conversation | Gốc của mọi dữ liệu project | Nguyên tử, một `created`, một `versioned` | `projects.spec.ts › tạo project`, `› rollback khi lỗi` |
| `changeLifecycle` | hàm | `projects/projects.service.ts:295` | Phần chung của bốn lệnh vòng đời | Nguồn của `project.lifecycle_changed` mà 7 luồng nghe | Một sự kiện, một Audit Event, một lời gọi hook mỗi lệnh thành công | `projects.spec.ts › mở lại project Archived`, `› hook vòng đời được gọi` |
| `createContextVersion` | hàm | `projects/projects.service.ts:240` | Thêm version, trỏ project tới nó | Version được Plan tham chiếu | Số version không trùng (khóa dòng project), bản cũ bất biến | `projects.spec.ts › hai lệnh tạo đồng thời` |
| `idempotent` | hàm | `projects/projects.service.ts:335` | Chạy lệnh có Idempotency-Key | Bốn lệnh ghi dùng | Cùng khóa cho project khác là 422 | `projects.spec.ts › Idempotency-Key của lưu trữ và xóa` |
| `restoreProject` | hàm | `projects/project-rules.ts:69` | Khôi phục khi now < purgeAfter | Dữ liệu sau hạn bị purge | Về `statusBeforeDeletion` | `project-rules.spec.ts`, `projects.spec.ts › khôi phục quá hạn và trong hạn` |
| `mayReadProject` | hàm | `projects/internal-projects.service.ts:119` | Quyết định token nào đọc được bundle | Cách ly context giữa project | Agent Run chỉ đọc project của mình, có `research_context` | `internal.spec.ts › bundle chỉ của project trong token` |
| `workflowCreatedHandler`, `workflowStatusHandler` | consumer | `workflow-replica/workflow-replica.ts:47`, `:61` | Ghi trạng thái workflow | Điểm nối với orchestration; sai thì chặn nhầm hay bỏ lọt | Bỏ bản có version không lớn hơn | `workflow-replica.spec.ts › sự kiện trùng và cũ`, `› workflow.created đến muộn` |
| `0003_workflow_replica.sql` | migration | `apps/workspace/migrations/` | Bảng bản sao, index, RLS, quyền | Đổi schema | Khớp DDL tham chiếu theo `pg_dump` | `db/migration.spec.ts` |

## 3. Quyết định kỹ thuật trong phạm vi

- Dùng `runIdempotent` của `@sires/platform` trực tiếp, không dùng `IdempotencyModule` như S02 và O7 nêu — interceptor chỉ băm body, mà lưu trữ và xóa không có body: cùng khóa cho project khác sẽ trả lại kết quả của project trước; phát lại qua interceptor cũng mất `ETag`, `Location`.
- Thêm `zod` (chạy) và `amqplib` (test) vào `apps/workspace/package.json`, cả hai từ catalog có sẵn.
- Độ dài chuỗi tính theo ký tự Unicode, như JSON Schema và `length()` của DDL; ký tự NUL và surrogate lẻ → 400 vì PostgreSQL không lưu được.
- `null` trong `updateProject` → 400 vì schema của hợp đồng không cho null; trường lạ bị bỏ qua, body không còn trường nào → 400.
- Id trong đường dẫn không phải UUID → 404 như không tồn tại.
- Danh sách: thời điểm mới nhất trước, tên A → Z, cùng giá trị thì theo id; cursor mang theo `sort`, dùng với cách sắp khác → 400.
- `application/merge-patch+json` đăng ký với Fastify ở `projects/projects.module.ts:41`.
- Tên Audit Event: `research_project.created|updated|archived|unarchived|deleted|restored|access_denied`, `research_context_version.created`, `project_directory.access_denied`. Xóa và khôi phục ghi `deleted` ở `toState`, `fromState` vì cột `status` không đổi.
- Bundle: token do `agent-core` tự ký (không phải Agent Run) bị từ chối; token của `planning` có `projectId` thì phải là project được đọc. Project đã xóa của chính tài khoản trả 404, không ghi Audit Event từ chối.
- Tên index `workflow_state_active_idx` do Dev đặt (DBQ-17 không nêu tên). Migration viết RLS và quyền riêng cho bảng mới, không gọi lại `grant_standard` vì hàm đó cấp lại UPDATE trên bảng bất biến.
- Nghe thêm `workflow.created` (PO chốt 09/12/2026, QC PR #187): ghi `Created` theo `aggregate.version`; thiếu `projectId` thì ghi với `project_id` = UUID nil (`UNKNOWN_PROJECT_ID`) và cổng đếm cả Workflow đó cho mọi project của tài khoản, tới khi `workflow.status_changed` đầu tiên ghi project thật (chặn thừa thay cho bỏ lọt; không đổi DDL). Hợp đồng: `workspace` trong `x-consumers`, `projectId` bắt buộc ở PR #198 (PO cho Dev cập nhật, 10/12/2026).
- Sự kiện `workflow.status_changed` thiếu `toState`, hoặc `toState` không phải trạng thái Workflow của hợp đồng (PRD 18.2), xử lý như thiếu `projectId` (EC24): log định danh, bỏ qua, xác nhận; bản sao giữ trạng thái cũ.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
