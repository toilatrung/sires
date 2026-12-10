# workspace

Luồng `workspace` (TypeScript, NestJS). Kế hoạch: [docs/tickets mục 3](../../docs/tickets/sections/03-track-plans.html#s-3-5).

## Phạm vi sở hữu

| Entity | Bảng | Ghi chú |
| --- | --- | --- |
| ResearchProject | `app.research_project` | Active ↔ Archived; xóa mềm 30 ngày (`deleted_at`, `purge_after`, `status_before_deletion`); tìm không dấu qua `search_tsv`; view `app.research_project_live` (chưa xóa) |
| ResearchContextVersion | `app.research_context_version` | Bất biến; project trỏ bản hiện hành |
| Conversation | `app.conversation` | Scope `global` hoặc `project` |
| Message | `app.message` | Bất biến |
| PendingAction | `app.pending_action` | Open → Resolved, Expired; tối đa một Open mỗi (tài khoản, kind, object) |
| Notification | `app.notification` | Unread → Read |
| (kỹ thuật) | `app.project_purge` | Theo dõi purge project ở các service (PID-00138) |

Ngoài ra có các bảng nền tảng của `00-common.sql`: `app.state_transition`, `app.outbox`, `app.inbox`, `app.idempotency_key`, `app.job_lock`.

| Mục | Giá trị |
| --- | --- |
| Database | `sires_workspace` (DDL tham chiếu: `docs/database/ddl/00-common.sql` rồi `workspace.sql`) |
| Cổng cục bộ | 3102 (ghi đè bằng biến `PORT`) |
| Hợp đồng | `paths/07-workspace-and-project.yaml`, `internal/workspace.yaml` |
| Bản sao chỉ đọc | `replica.workflow_state`: trạng thái workflow của orchestration, từ sự kiện `workflow.created`, `workflow.status_changed` (mục dưới). Workspace sở hữu project; service khác giữ bản sao `replica.project_state` từ `project.lifecycle_changed` |

## API

Đã hiện thực (PID-00044) ở `src/projects/`: ResearchProject, ResearchContextVersion và Conversation của project (chỉ tạo cùng project). Đường dẫn như hợp đồng, không có tiền tố `/api/v1` (thuộc gateway).

| Nhóm | Operation | Người gọi |
| --- | --- | --- |
| Project | `listProjects`, `createProject`, `getProject`, `updateProject`, `archiveProject`, `unarchiveProject`, `deleteProject`, `restoreProject` | Researcher qua `gateway` |
| Research Context | `listContextVersions`, `createContextVersion`, `getContextVersion` | Researcher qua `gateway` |
| Nội bộ | `getProjectContextBundle` | `agent-core` (token Agent Run của đúng project, phạm vi có `research_context`), `planning` |
| Nội bộ | `getProjectDirectory` | `agent-core` |
| Nội bộ | `searchWorkspace` (chỉ project) | `gateway` |

Project của tài khoản khác và project đã xóa mềm trả `404`; riêng `restoreProject` và `listProjects?status=deleted` thấy project đã xóa mềm. Thời điểm hiện tại lấy từ `CLOCK` (`src/projects/clock.ts`), không dùng `now()` của database. Điểm gọi `PROJECT_LIFECYCLE_HOOK` (`src/projects/lifecycle-hook.ts`) chạy trong giao dịch của lệnh lưu trữ, mở lại, xóa, khôi phục; PID-00064 gắn bản hiện thực.

## Sự kiện phát

Ghi vào `app.outbox` trong giao dịch của lệnh; `OutboxRelay` của `@sires/platform` (chạy trong `src/app.module.ts` bằng vai trò `_system`) phát lên exchange `sires.events`.

| Routing key | Khi nào |
| --- | --- |
| `project.lifecycle_changed.<change>` | `created`, `archived`, `unarchived`, `deleted`, `restored` |
| `research_context.versioned` | Research Context mới, kể cả v1 khi tạo project |
| `audit.recorded` | Mọi lệnh ghi và truy cập bị từ chối của API nội bộ |

## Bản sao trạng thái workflow

Workspace không gọi orchestration. Consumer ở `src/workflow-replica/` (queue `workspace.events`, bind `workflow.created` và `workflow.status_changed.*`, vai trò `_system`) giữ trạng thái mới nhất của từng workflow trong `replica.workflow_state`: bỏ sự kiện trùng theo id (inbox) và bản có `aggregate.version` không lớn hơn `source_version`; `workflow.status_changed` thiếu `projectId` bị bỏ qua kèm log cảnh báo; `workflow.created` thiếu `projectId` vẫn được ghi với project chưa biết (UUID nil) và chặn mọi project của tài khoản tới khi `workflow.status_changed` đầu tiên cho biết project. Còn workflow ở `Created`, `Running`, `Waiting for User`, `Paused` hoặc `Interrupted` thì lưu trữ và xóa project trả `409 active_workflow_exists`; `summary.activeWorkflows` dùng cùng truy vấn. Bản sao bắt đầu rỗng và trễ theo sự kiện. Service chỉ có một consumer: PID sau thêm handler vào module này.

## State machine

Khai báo một lần, dạng dữ liệu, ở `src/domain/state-machines.ts` (PID-00017; helper `defineStateMachine` của `@sires/platform`, PID-00158). Chỉ cặp, không điều kiện: PID-00044, PID-00064 dùng lại và thêm điều kiện (ví dụ không lưu trữ project khi còn Workflow hoạt động).

| Machine | Cặp |
| --- | --- |
| `research_project` | Active → Archived, Archived → Active |
| `pending_action` | Open → Resolved, Open → Expired, Expired → Resolved |
| `notification` | Unread → Read |

Kiểm ở domain: `assertResearchProjectTransition`, `assertPendingActionTransition`, `assertNotificationTransition` (cặp ngoài bảng, kể cả cùng trạng thái → `InvalidTransitionError`, `invalid_transition`). Database kiểm lần hai bằng trigger `*_state`. Dòng `app.state_transition` sinh từ khai báo: migration `0001_state_transition.sql` là đầu ra của `pnpm exec sires-state-transition-sql dist/domain/state-machines.js`. Đổi khai báo: build, chạy lại lệnh, đặt SQL vào một migration mới.

## Cấu hình

| Biến | Dùng cho |
| --- | --- |
| `DATABASE_APP_URL` | DSN vai trò `sires_workspace_app` (request; RLS theo `app.account_id` qua `withAccountTransaction`) |
| `DATABASE_SYSTEM_URL` | DSN vai trò `sires_workspace_system` (consumer, job; BYPASSRLS) |
| `DATABASE_POOL_MAX` | Số kết nối tối đa mỗi pool, mặc định 10 |
| `DATABASE_MIGRATOR_URL` | DSN người chạy migration (chỉ lệnh migrate đọc) |
| `RABBITMQ_URL` | URL RabbitMQ (`amqp://`, `amqps://`) của relay outbox và consumer sự kiện. Broker từ chối hay chưa có thì service vẫn lên, `/health` vẫn 200 và thử lại: sau khi triển khai kiểm queue `workspace.events` có consumer |
| `LOG_ACCOUNT_HASH_KEY` | Khóa băm tài khoản trong log, nên đặt; thiếu thì mỗi tiến trình dùng khóa ngẫu nhiên, `account_hash` không so được giữa các pod |
| `SERVICE_AUTH_PUBLIC_KEYS` | JWKS khóa công khai của môi trường để kiểm token nội bộ |
| `SERVICE_AUTH_DEV_SEED` | Chỉ máy Dev, thay `SERVICE_AUTH_PUBLIC_KEYS` (cùng seed với các service khác); bị từ chối khi `NODE_ENV=production` |

Thiếu biến database, `RABBITMQ_URL` hay khóa công khai thì workspace không khởi động; thông báo nêu tên biến, không nêu giá trị. Workspace không gọi service khác nên không có khóa ký.

**Service token:** mọi route trừ `/health` cần token nội bộ (`ServiceAuthGuard` của `@sires/platform`, gắn toàn cục ở `src/auth/service-auth.ts`): thiếu hay sai token → `401 invalid_service_token`; người gọi ngoài `x-callers` của route (`@InternalCallers(...)`) → `403 caller_not_allowed`. Route mới phải khai `@InternalCallers` theo hợp đồng.

## Chạy

```bash
pnpm --filter @sires/workspace dev
```

Kiểm tra: `curl http://localhost:3102/health`.

## Database và migration

Bốn vai trò theo database 3.2, do hạ tầng tạo (máy Dev: compose của PID-00159); migration không tạo vai trò: `sires_workspace_owner`, `_app`, `_system`, `_purge`.

Migration ở `migrations/` là custom migration SQL của drizzle-kit (có journal), chỉ tiến:

- `0000_init.sql`: nguyên văn `00-common.sql` rồi `workspace.sql`, trừ khối `INSERT INTO app.state_transition`.
- `0001_state_transition.sql`: 6 dòng `app.state_transition` sinh từ khai báo.
- `0002_ec09_jsonb_helpers.sql`: sửa ba hàm kiểm JSON của `00-common.sql` (`is_actor_ref`, `is_approval_record`, `is_provenance`) trả false thay vì NULL (EC09, PO 24/11/2026).
- `0003_workflow_replica.sql`: bảng bản sao `replica.workflow_state` kèm index, RLS và quyền (DBQ-17 mục 1).

Tạo migration mới: `pnpm --filter @sires/workspace exec drizzle-kit generate --custom --name <tên>`, rồi `node scripts/docs/add-license.mjs`. Áp migration: `pnpm --filter @sires/workspace build` rồi `DATABASE_MIGRATOR_URL=postgres://… pnpm --filter @sires/workspace migrate` (`node dist/migrate.js`, dùng `migrate()` của drizzle-orm, không cần drizzle-kit). Job migration của chart chạy cùng lệnh (`migration.enabled`, `migration.command` ở `deploy/values.yaml`).

Test (`pnpm nx run @sires/workspace:test`) cần Docker: PostgreSQL 16 và RabbitMQ qua Testcontainers, test tự tạo bốn vai trò. `src/db/migration.spec.ts` so `pg_dump --schema-only` với database dựng từ hai file DDL; hai file DDL là input của target test.

## Ranh giới

Chỉ luồng `workspace` sửa thư mục này. Không import mã hay đọc database của service khác; gọi qua hợp đồng ở `docs/api-design` (quy tắc 1.4.1–1.4.6, [docs/tickets mục 1](../../docs/tickets/sections/01-tracks-and-boundaries.html#s-1-4)). Migration đặt ở `migrations/`, giá trị Helm riêng ở `deploy/values.yaml`.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../LICENSES.md).
