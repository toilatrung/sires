# API — SIRes (MVP)

PC-09 E2: thống nhất ModelCapability và context window trong hợp đồng public, identity và agent-core; mock và nhãn Agent Models đồng bộ. PC-09 K5: ApprovalRecord.decision chỉ còn approved, rejected. Ràng buộc JSONB ở PR riêng PC-05 P12.

Đặc tả OpenAPI 3.1 cho SIRes ở mức MVP, suy ra từ PRD v1.0 tại [../overview/index.html](../overview/index.html).
Trạng thái: **Assumption — bản đề xuất của biên soạn**, chưa phải quyết định kiến trúc; technology stack chưa chọn (DEC-27, OQ-091).
Kế hoạch triển khai lập riêng, ngoài PRD (DEC-49); spec không gắn milestone.

### Thay đổi gần nhất — quyền đọc bản thảo của Agent Run, từ vựng `agentScope.read` (08/12/2026)

PO duyệt ngày 08/12/2026 ba đề xuất rút ra từ QC độc lập PR #182 (PID-00053, phát hiện G1, G2). Phiên do PO giao áp dụng. Tương thích ngược: chỉ đổi mô tả, ví dụ và `x-requirements`; không đổi kiểu, trường bắt buộc hay mã lỗi đã khai.

- `internal/schemas.yaml#/ServiceTokenClaims`: `agentScope.read` có mô tả từ vựng — mỗi giá trị là `TypedRef.type` của loại entity agent được đọc, có thể kèm `:<trạng thái>` khi chỉ được đọc entity ở trạng thái đó (ví dụ `artifact:Accepted`); bản thảo dùng `manuscript_file`, cấp cho Writing Agent (PRD 3.3). `components/schemas/common.yaml#/TypedRef`: ví dụ của `type` thêm `manuscript_file`.
- `internal/manuscript.yaml` `getManuscriptContextBundle`: chỉ nhận token Agent Run (`act.type = agent`) của đúng project được hỏi, có `manuscript_file` trong `agentScope.read`. Token không phải Agent Run, Agent Run của project khác, thiếu `manuscript_file` hoặc project không thuộc tài khoản của token trả `404 not_found` và ghi Audit Event `manuscript.access_denied` trong tài khoản của token (CTX-ISOLATION-001, kiến trúc 10.4); đọc hợp lệ không ghi gì. `x-requirements` thêm `CTX-ISOLATION-001`.
- Hồ sơ ticket sửa cùng PR: PID-00053 S08, EC22, AC `CTX-ISOLATION-001-AC01` (phần thuộc luồng); `deleted_at` của replica vòng đời project chỉ đặt khi `change = deleted`, mọi change khác ghi rỗng vì sự kiện mới hơn `restored` có thể đến trước nó (PID-00053 S02, EC24; PID-00049 S01).
- Kéo theo, làm trong ticket của luồng chủ: registry của agent-core cho Writing Agent có `manuscript_file` trong `contextScope` (PID-00048); orchestration chép `contextScope` vào `agentScope.read` khi phát token (PID-00047, đã ghi ở hồ sơ); Context Assembler gọi bundle bằng token Agent Run (PID-00072). PR #182 đã làm theo hợp đồng mới (commit 998f53d).
- Lint `openapi.yaml`, `internal/*.yaml`, `events/asyncapi.yaml`; `dist/openapi.bundled.yaml` dựng lại.

### Thay đổi trước — áp dụng PC-08, làm rõ sprint 1 PH-02 (05/12/2026)

PO chốt [phiếu chốt PC-08](../tickets/sign-offs/PC-08-sprint-01-clarify.html) ngày 05/12/2026 (Phần I 13 mục; Phần II–IV giữ 59 mục). Phiên do PO giao áp dụng Phần IV (“Phải sửa ở nguồn” của 9 PID sprint 1) và mã đã cấp (OQ-130–OQ-137, DBQ-17–DBQ-21). Không có `default:` mới ở trường tùy chọn của request; `ManuscriptCreate.compiler` bỏ `default: pdflatex` (mặc định ghi trong mô tả). **Không tương thích ngược** ở bốn chỗ: `requestPlanProposal` trả `202 {requestId}` thay cho `WorkflowAccepted`; `PlanContent.deliverables`, `milestones` thành đối tượng có liên kết; `AgentRun.usage` có thể `null`, `adapterVersion` không còn bắt buộc; `SearchResult.objectType` bỏ `message`.

- **Mã lỗi.** `ErrorCode` thêm `model_capability_missing` (422; `libs/ts/platform` `catalog.ts`, `sires_common` `errors.py` cùng thứ tự); `components/schemas/orchestration.yaml` thêm `WorkflowErrorCode` = `ProviderErrorCode` cộng `agent_not_ready` cho `Workflow.lastError.code` và payload `workflow.status_changed` (OQ-132).
- **Agent Models (PID-00043).** `listAgentModelAssignments` chỉ trả dòng đã lưu; `setAgentModelAssignment` chỉ nhận model thuộc `availableModels` (`422 model_not_available`; nhập tay chờ OQ-136), thiếu năng lực bắt buộc trả `422 model_capability_missing`; `clearAgentModelAssignment` trả `409 action_not_allowed_in_state` khi `default` không dùng được hoặc `agent = default`.
- **Workspace (PID-00044).** `createProject` tạo nguyên tử project, Research Context v1 và Conversation `scope = project`; `404` cho project của tài khoản khác hoặc đã xóa mềm; `createContextVersion` trả `409 base_revision_mismatch` khi `basedOnVersionId` lệch; `searchWorkspace` chỉ trả project; `ResearchProject`, `ResearchContextVersion` thêm mô tả (`lastActivityAt`; `activeTaskId`, `summary`, `sourceMessageId` chờ DBQ-17). AsyncAPI: workspace nghe `workflow.status_changed` cho bản sao trạng thái.
- **Audit (PID-00045).** `AuditEvent` thêm `provider`, `model` tùy chọn (OQ-131; DDL chờ DBQ-21), `summary` tối đa 2000 ký tự; `AuditEventCategory` ghi cách gán lúc đọc theo bảng của OQ-124 (đóng); `listProjectAuditEvents`, `listAccountAuditEvents` thêm lọc `from`, `to` (`400` khi `from` ≥ `to`); `projectId` không thuộc tài khoản trả trang rỗng.
- **Agent Run (PID-00047).** `AgentRun` thêm `agentDefinitionVersion`, `promptTemplateVersion`, `retrievalConfigVersion`; `usage` có thể `null` khi run chưa gọi provider. `internal/orchestration.yaml`: engine chỉ giao khi `getAgentSetup` trả `ready = true` (OQ-132); heartbeat của run bị hủy cùng workflow trả `200 cancelRequested = true`; `400`, `404` cho kết quả, thất bại; thất bại đến muộn trả `409`, không đặt `discarded`; `agentScope.taskIds` chưa có Task phụ thuộc (OQ-137).
- **Plan (PID-00049).** `requestPlanProposal` phát `plan.generation_requested` và trả `202 {requestId}`; `createPlanVersionFromAgent` nhận `PlanContent` cùng `changeSummary`, `basedOnVersionId`, `contextVersionId`; `submitPlanVersion` kiểm deliverable có Task tạo ra, milestone gắn Phase hoặc Task (`400`), chu trình chỉ chặn lúc trình duyệt; `approvePlanVersion` duyệt nhanh Draft `minor` trong một giao dịch, `If-Match` bắt buộc với Draft (`428`, `412`); `plan.yaml` thêm `PlanDeliverable`, `PlanMilestone`.
- **Research, evidence (PID-00051, PID-00052, PID-00053).** `internal/research.yaml` thêm `getFileUploadInternal` (cho manuscript đọc file tải lên; DDL chờ DBQ-19); tìm nội bộ chỉ trả artifact; `EvidenceRetrievalRequest.topK`, `persist` bỏ `default:` (`topK` theo `RetrievalConfig.top_k`, 8 ở rc-1), `EvidenceRetrievalResult` thêm `suggestedAction`; `Reference` sửa ví dụ mã lỗi index cho khớp enum của `reference.indexing_status_changed`; `paths/11-…` khai `404`, `400` và `suggestedAction` khi không có reference Indexed.
- **Manuscript (PID-00053, PID-00054).** `Compiler` mô tả `lualatex` không được nhận (`400 validation_failed`; OQ-134) — giá trị còn trong enum tới khi `apps/web` bỏ phép so sánh với nó, sau đó gỡ cùng CHECK của DDL; `paths/12-…`: `initManuscript`, `updateManuscriptBuildConfig` trả `400` cho `lualatex` và khai `404`; commit trả `413 payload_too_large` khi một file vượt 50 MiB (00053.C1); `internal/manuscript.yaml`: `fileTree` luôn trả, mỗi đường dẫn có file là một mục `bundle.entries`.
- **Kéo theo, sửa cùng PR (PO chọn 05/12/2026).** `apps/web` sửa tối thiểu theo hợp đồng mới: Agent Run hiện “chưa có” khi `usage = null`, tổng usage của workflow bỏ run chưa có usage; trang Plan sau `202 {requestId}` hiện thao tác dài và dẫn tới Activity của project (Workflow do orchestration tạo sau); nội dung Plan hiện `text` của deliverable, milestone; duyệt gửi `If-Match` theo `rowVersion`; dữ liệu mẫu theo `PlanContent` mới. `assumptions` vẫn hiện nguyên giá trị (id Context Item), chưa tra tên — phần nhập, hiển thị liên kết thuộc PID-00082. DDL tham chiếu không sửa trong PR này (CH.C1: DDL và migration ở PR của PID chủ).
- Lint `openapi.yaml`, `internal/*.yaml`, `events/asyncapi.yaml`; `dist/openapi.bundled.yaml` dựng lại; `check-drift` TS chạy sau khi sinh lại kiểu.

### Thay đổi trước — nguồn revision `manual_submission`, PC-07 C3 (DEC-68), làm rõ PID-00053 (04/12/2026)

PO chốt ở [phiếu chốt PC-07](../tickets/sign-offs/PC-07-consolidated.html) mục C3 (DEC-68); chi tiết luồng PO trả lời trong phiên làm rõ PID-00053 ngày 04/12/2026 (REST nội bộ; `beforeHash` từng file, một revision cho một lần nộp). Tương thích ngược: thêm giá trị enum ở phản hồi, một operation nội bộ, trường tùy chọn và mô tả; không có `default:`.

- `components/schemas/manuscript.yaml#/ManuscriptRevision`: `source` thêm `manual_submission` (khớp PRD 18.1); `taskId` mô tả luôn có khi `source = manual_submission`.
- `internal/manuscript.yaml`: operation mới `createRevisionFromManualSubmission` (`POST /internal/projects/{projectId}/manuscript/manual-submission-revisions`, tag mới `Manual submissions`, `x-callers: [planning]`, `Idempotency-Key`): mọi file của một lần nộp vào một revision `manual_submission`, cha là revision hiện hành; `add` hoặc `modify` theo đường dẫn; `beforeHash` lệch (hoặc thiếu khi file đã có) trả `409 base_revision_mismatch`, project chưa khởi tạo Manuscript trả `409 action_not_allowed_in_state`, không ghi gì; `references.bib` trả `400`; file vượt giới hạn dung lượng cấu hình trả `413 payload_too_large` (con số chờ PO, PC-08). Thân: `taskId`, `submittedBy` (ActorRef Researcher, vì planning ký token của mình), `artifactVersionIds`, `files[]` (`path`, `content` hoặc `fileUploadId`, `beforeHash`).
- `components/schemas/plan.yaml#/ManualSubmission`: `outputs[]` thêm `manuscriptPath`, `beforeHash` (tùy chọn); mô tả một revision cho mọi file bản thảo của lần nộp.
- `paths/09-…` (`submitManualWork`): mô tả gọi manuscript trước T-11 và hai lỗi `409`; `x-requirements` thêm MS-REVISION-001.
- Chưa sửa: DDL `manuscript.sql` (CHECK `source`, ràng buộc `taskId` khi `manual_submission`) và database 8.4 sửa cùng migration ở PID-00053 S01 (PO chọn trong phiên, để test migration của manuscript không lệch DDL); cách manuscript lấy nội dung `fileUploadId` từ research (hợp đồng nội bộ của research, cần DBQ) và cột `message` của revision chờ PO ở [PC-08](../tickets/sign-offs/PC-08-sprint-01-clarify.html). Phía gọi: PID-00074 (planning); phía nhận: PID-00053.
- Lint `openapi.yaml`, `internal/manuscript.yaml`; `dist/openapi.bundled.yaml` dựng lại.

### Thay đổi trước — trùng DOI, hạn mức Google Scholar, usage tổng hợp, nhóm Audit Event, PC-07 (04/12/2026)

PO chốt ở [phiếu chốt PC-07](../tickets/sign-offs/PC-07-consolidated.html) mục C1 (DEC-66), E1, F2, F3 (cùng B5 cho con số hạn mức tháng). Tương thích ngược: chỉ thêm operation, trường và tham số tùy chọn, giá trị ví dụ và mô tả; không đổi DDL.

- **C1 — trùng DOI (DEC-66; LIB-IMPORT-001-AC03, LIB-IMPORT-002-AC02, PRD 18.5).** Mục nhập trùng DOI không tự tạo reference, ở trạng thái trùng lặp kèm đề xuất gộp; “Tạo reference riêng” khi metadata nguồn sai tạo Reference Pending Approval mang `duplicateWarnings` (`matchedOn = doi`), duyệt riêng. `importDiscoveredResults` thêm `createSeparateIds` (mã phải có trong `discoveredResultIds`); `ReferenceManualCreate` thêm `createSeparate` (boolean, mặc định `false`; schema thêm `type: object` + `properties` cạnh `oneOf`); phản hồi `201` của `createReferenceManually` thêm `duplicates[]` (`input`, `entry`, `duplicateOfReferenceId`, `duplicateOfReferenceStatus`); mô tả `DiscoveredResult.importState`, `Reference.duplicateWarnings` theo DEC-66; `x-decisions: [DEC-66]` ở `importDiscoveredResults`, `createReferenceManually`, `createReferenceProposals`. `internal/library.yaml` (`createReferenceProposals`): library tự kiểm DOI, trùng thì không tạo, mục vào `rejected` với `code = duplicate_doi` (thêm vào ví dụ `WriteAck.rejected.code`), trừ mục trong `createSeparateIds`. DEC-66 chỉ nêu trùng Trusted Reference; trùng reference chưa Trusted tạm xử lý như vậy (Assumption, chờ PO). PDF (`importReferenceFromPdf`) chưa có cách báo mục trùng và tạo riêng, chờ PO.
- **E1 — hạn mức Google Scholar giữa orchestration và library.** orchestration giữ `Workflow.scholarSearch.limit`, `used` và gửi phần còn lại qua `AgentRunWorkOrder.scholarLimit` (mới, `internal/schemas.yaml`); agent-core chuyển vào `scholarLimit` (mới) của `searchSourcesTool`, trừ dần trong Agent Run; library gọi SerpApi, đếm hạn mức tháng theo tài khoản và trả `scholarUsed`, `limitReached` (schema mới `ScholarLimitReached`: `reason` `run_limit` | `monthly_limit`, `pending`); agent-core báo tổng ở `AgentRunResult.scholarSearch`, `AgentRunFailure.scholarSearch` (schema mới `ScholarSearchReport`: `used`, `limitReached`); orchestration cộng vào `Workflow.scholarSearch`. library không đọc `googleScholar` trong `search`, `authorSearch` của tool. `DiscoverySource.monthlyQuota`: library đếm `used`; `limit` mặc định 250 lượt/tháng mỗi tài khoản cho dev và staging, đổi bằng cấu hình (B5). Mô tả `startAgentRun`, `submitAgentRunResult`, `submitAgentRunFailure`, `Workflow.scholarSearch` theo cách chia này. Kiến trúc 3 sửa theo mô tả này ở phiên khác.
- **F2 — usage tổng hợp (NFR-USAGE-002).** Operation mới `getUsageSummary` (`GET /usage`, tag `Orchestration`, P1) ở `paths/14-…` vì mục 16 không có file `paths/` riêng và orchestration sở hữu Agent Run, usage (kiến trúc 3); gateway định tuyến như API công khai khác của orchestration, không cần hợp đồng nội bộ. Lọc `projectId`, `taskId`, `agent`, `providerConnectionId`, `from`, `to` (theo `AgentRun.endedAt`), nhóm `groupBy` (`UsageGroupBy`: `project`, `task`, `agent`, `providerConnection`); phản hồi `UsageSummary` (`groupBy`, `total`, `groups[]` của `UsageGroup`), dùng lại `UsageTotal`; tổng các nhóm bằng `total`. Hiện thực: luồng orchestration; giao diện: PID-00059.
- **F3 — nhóm “Loại sự kiện” của History.** `AuditEvent.category` (tùy chọn) và schema mới `AuditEventCategory` (`approval`, `change`, `decision`, `agent_event`); tham số mới `AuditEventCategoryFilter` (`category`, mảng, `style: form`, `explode: false`) ở `listProjectAuditEvents`, `listAccountAuditEvents`. audit gán nhóm theo `action` bằng bảng action → category do PO duyệt (bảng chưa có trong hợp đồng); service nguồn không gửi (`audit.recorded` ghi rõ); không vào `required`. `exportProjectAuditEvents` không thêm lọc, JSON và CSV có `category`.
- `openapi.yaml`: path `/usage`, mô tả tag `Orchestration`; `index.html`: path 14 có 27 operation, tổng 136 path, 168 operation. `dist/openapi.bundled.yaml` dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml`; lint `openapi.yaml`, 9 file `internal/`, `events/asyncapi.yaml` sạch.
- Ticket cần cập nhật mục 2.3 (chưa sửa trong thay đổi này): PID-00059 (I1, I2), PID-00098 (LIB-IMPORT-002-AC02, EC25), PID-00076, PID-00050, PID-00046.

### Thay đổi trước — dữ liệu SSE `chat.delta`, Agent Run của lượt trả lời, PID-00058 (27/11/2026)

Phải sửa ở nguồn mục 1, 2 của PID-00058 (H6, H15), chốt theo đề xuất (PO ủy quyền 26/11/2026). Tương thích ngược: chỉ thêm trường tùy chọn ở phản hồi và mô tả.

- `components/schemas/orchestration.yaml#/Event`: thêm trường tùy chọn `conversationId`, `agentRunId`, `seq`, `text`, `final`, chỉ có ở `chat.delta` (khi đó bốn trường đầu luôn có) — đúng payload `chatDelta` của `events/asyncapi.yaml`, bỏ `accountId`. Không tách schema `oneOf`, để type `Event` của `PublicApi` giữ dạng cũ cho PID-00012, PID-00013. Web dùng `Event` thay cho `ChatDeltaMessage` (PID-00058 S04).
- `paths/14-shared-context-and-orchestration-architecture.yaml#/events` (`streamEvents`): mô tả nêu dữ liệu của `chat.delta`, đoạn không bền và không phát lại, nối lại thì client đọc lại tin nhắn đã lưu bằng `listMessages`; `x-requirements` thêm `NFR-PERF-005`. Hiện thực phía gateway: PID-00061.
- `components/schemas/project.yaml#/MessageAccepted` (`sendMessage`): thêm `agentRunId` tùy chọn của Agent Run Orchestrator trả lời tin nhắn, để giao diện theo dõi lỗi khi chưa có `chat.delta` và không có `workflowId`. Hiện thực: PID-00063 (`sendMessage`), PID-00068 (lượt chat). Cách điền lúc trả `202` khi F-04 tạo lượt sau `message.posted` (cũng là cách điền `workflowId` sẵn có) chờ PO.
- `dist/openapi.bundled.yaml` dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml`.
- Ticket cập nhật: PID-00058 (mục 5, brief, S04, S06).

### Thay đổi trước — tín hiệu SSE và đăng xuất RP-initiated, PC-05 P2, P3 (27/11/2026)

Phiếu chốt cuối PH-01 ([PC-05](../tickets/sign-offs/PC-05-ph01-final.html)) P2, P3, chốt theo đề xuất (PO ủy quyền 26/11/2026); yêu cầu từ PID-00012 H5, H9 (chặn S12, S14).

- `paths/14-shared-context-and-orchestration-architecture.yaml#/events` (`streamEvents`) và `components/schemas/orchestration.yaml#/Event`: `Last-Event-ID` không còn phát lại được (cũ hơn 24 giờ của log, ADR-07; không có trong log của tài khoản; sai định dạng) → gateway vẫn trả `200`, gửi đầu luồng bản ghi `event: replay.unavailable`, rồi chỉ phát sự kiện mới. `Event.type` thêm `replay.unavailable` (không phải message AsyncAPI; chỉ có `id`, `type`, `at`; `id` là vị trí mới nhất của log). Không dùng mã phản hồi vì `EventSource` không đọc được status khi tự nối lại. Tương thích ngược (thêm giá trị enum ở phản hồi). Kiến trúc F-03 đổi `resync` thành `replay.unavailable`. Hiện thực phía gateway: PID-00040. `openapi.yaml` khai thêm `components.schemas.Event` (trỏ `orchestration.yaml#/Event`) để bundle và `PublicApi` của `@sires/contracts` có type `Event` (PID-00012 S05, PID-00013 S03; yêu cầu của phiên PID-00012 và phiếu I1 của PID-00013); cùng lúc sửa ref hỏng `common.yaml#/Id`, `common.yaml#/Timestamp` trong `x-event-schema` của `/events` ở bundle cũ (nay là `#/components/schemas/Id`, `#/components/schemas/Timestamp`; `redocly lint dist/openapi.bundled.yaml` sạch).
- `paths/15-settings-and-sign-in.yaml#/auth/logout` (`logout`): bỏ `204`, `401` và header `X-CSRF-Token`; web gửi form HTML (`application/x-www-form-urlencoded`, trường bắt buộc `csrfToken`); `303` tới `end_session_endpoint` của IdP đang cấu hình (eTroy OIDC; cục bộ và staging PH-02 là OIDC mock PID-00160) kèm `client_id`, `post_logout_redirect_uri` (ADR-27), không gửi `id_token_hint`; không còn phiên thì `303` tới `post_logout_redirect_uri`; sai token thì `403`. Đổi phá vỡ nhưng chưa có bên gọi hay hiện thực (PID-00012 S14, PID-00038 chưa làm), nên sửa thẳng trong `0.1.0-mvp`. Quy ước CSRF ở `openapi.yaml`, `parameters.yaml#/CsrfToken`, `responses.yaml#/Forbidden`, `index.html` và kiến trúc 10.5 ghi ngoại lệ này. Hiện thực phía gateway: PID-00038 (guard CSRF của PID-00014 nhận trường `csrfToken` cho riêng route này).
- `components/schemas/account.yaml#/Preferences.timezone`: thêm mô tả — giao diện không dùng để hiển thị, ngày giờ theo múi giờ trình duyệt (UX-I18N-004, PID-00012 EC21, PC-05 P4).
- `.redocly.lint-ignore.yaml` bỏ qua `operation-2xx-response` cho `logout` như `startLogin`, `completeLogin`. `dist/openapi.bundled.yaml` dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml` (lint sạch).
- Ticket cập nhật: PID-00012 (S12, S14, mục 5, đặt Sẵn sàng), PID-00013 (mục “Phải sửa ở nguồn”: mock chưa giả lập `replay.unavailable`).
### Thay đổi trước — đăng nhập, ngưỡng, embedding, Profile cho PID-00036 (27/11/2026)

Theo “Phải sửa ở nguồn” của PID-00036 (H3, H11, H14, H16), chốt theo đề xuất, PO ủy quyền 26/11/2026.

- `paths/15-settings-and-sign-in.yaml#/auth/login` (`startLogin`): IdP không khả dụng → `302` tới `/sign-in?error=oidc_unavailable` (giữ `returnTo`), bỏ `503` vì đây là điều hướng trình duyệt; IdP là eTroy OIDC hoặc OIDC mock (PID-00160) ở cục bộ, staging PH-02.
- `#/auth/callback` (`completeLogin`): thêm tham số `error`, `error_description` (IdP trả thay cho `code`); `code` hết bắt buộc. Thất bại chuyển về `/sign-in?error=` với `login_cancelled` (`access_denied`), `oidc_unavailable`, `login_failed`, giữ `returnTo`. Phía gateway: PID-00038.
- `components/schemas/account.yaml`: `VerificationThresholds.defaults` (chỉ đọc, cùng cấu trúc ngưỡng; giá trị do PID-00041 giữ); `EmbeddingSettings.indexedReferenceCount` (chỉ đọc; số Reference phải index lại khi đổi model; phía knowledge); `Profile.googleScholarProfileUrl` nhận `null` (merge-patch xóa liên kết).
- Tương thích ngược: chỉ thêm trường chỉ đọc, nới kiểu, thêm tham số tùy chọn; `startLogin` đổi `503` sang `302` khi chưa có hiện thực (PID-00038 chưa làm). `dist/openapi.bundled.yaml` dựng lại, lint sạch.
### Thay đổi trước — mã lỗi provider `invalid_request`, DEC-62 (27/11/2026)

Phiếu chốt cuối PH-01 ([PC-05](../tickets/sign-offs/PC-05-ph01-final.html)) S-OQ-113, S-M1, chốt theo đề xuất (PO ủy quyền 26/11/2026); trả lời OQ-113 (DEC-62).

- `components/schemas/common.yaml#/ProviderErrorCode`: thêm `invalid_request` — provider từ chối yêu cầu bằng HTTP 400 không thuộc mã khác (tham số không hợp lệ; schema hay khai báo công cụ bị từ chối); cố định, không thử lại. Mô tả theo kiến trúc 8.4 (đã thêm dòng ánh xạ và bảy bổ sung của SPK-01).
- Tương thích ngược với bên đọc theo hợp đồng (thêm giá trị enum ở dữ liệu trả về: `ProviderConnection` kiểm tra, `AgentRun.error`, `AgentRunResult` nội bộ). Danh mục đóng trong mã phải thêm cùng giá trị: `sires_common.model_gateway.ProviderErrorCode` (luồng platform); adapter thật ở PID-00070.
- `dist/openapi.bundled.yaml` dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml` (lint `openapi.yaml`, `internal/agent-core.yaml` sạch).
### Thay đổi trước — sơ đồ, claim, evidence, artifact, workflow cho PID-00114 (27/11/2026)

Theo “Phải sửa ở nguồn” của PID-00114 (khu vực research; H5–H8, H10, H11, H13), chốt theo đề xuất, PO ủy quyền 26/11/2026. Mọi trường mới là tùy chọn và chỉ đọc (trừ `ArtifactVersionCreate.diagramType`, `createClaimsBatch` `anchor` là trường gửi tùy chọn): tương thích ngược, không đổi operation.

- `components/schemas/manuscript.yaml`: schema mới `DiagramValidationStatus` (`valid`, `syntax_error`, `render_error`), `DiagramValidation` (`status`, `errors[] {line, message}`; DIAG-SOURCE-001, DIAG-VALIDATE-001), `ManuscriptUsage` (`path`, `revisionId`, `revisionNumber`, `changeProposalId`, `citationKeys`, `at`; SYN-PERSIST-001). `DiagramType.id` ví dụ theo năm loại của DIAG-TYPES-001 (`sequence`, `component`, `activity`, `state`, `workflow`), bỏ `class`, `er`, `gantt`, `mindmap`; ví dụ `DiagramRequest.diagramType` đổi `flowchart` thành `workflow`.
- `components/schemas/artifact.yaml`: `ArtifactVersion.validation`, `diagramType` (diagram), `claimAnchors[]` (synthesis; schema mới `ClaimAnchor {claimId, charStart, charEnd}`; UX-CLAIM-001-AC01), `manuscriptUsages[]`; `ArtifactVersionCreate.diagramType` (bỏ trống thì giữ loại của version gốc), mô tả ghi System kiểm tra nguồn khi lưu.
- `components/schemas/evidence.yaml`: `EvidenceInContext.linkedArtifactVersions[]` (`TypedRef`), `manuscriptUsages[]`; `Claim.needsReviewReasons[]` (cùng dạng `Task.needsReviewReasons`), `Claim.supportOverride` (schema mới `SupportStatusOverrideRecord {supportStatus, reason, by, at}` hoặc `null`; CLAIM-SUPPORT-001 “đã ghi đè”), `Claim.manuscriptUsages[]`; `VerificationResult.details[]` có `evidenceId`, `citationKey`, `relation`, `score`, `rationale` theo `assessments` của `recordVerificationResults` (vẫn cho trường khác).
- `components/schemas/common.yaml#/TypedRef`: `artifactId` khi `type = artifact_version` (server điền). `components/schemas/orchestration.yaml#/Workflow`: `subject` (`TypedRef`: claim của `verifyClaim`, artifact của `requestDiagram` có `revisesArtifactId`); chỉ sửa schema `Workflow`.
- `internal/research.yaml` (`createClaimsBatch`): mỗi claim nhận `anchor {charStart, charEnd}` trong `content` của artifact version ở `artifactOutputIndex`; thêm SYN-REVIEW-001 vào `x-requirements`. `paths/14-…` (`acceptArtifactVersion`): mô tả ghi điều kiện `validation.status = valid`.
- Phía backend: PID-00106 (Artifact: `validation`, `diagramType`, `claimAnchors`, `manuscriptUsages`), PID-00107 (kiểm nguồn khi lưu), PID-00078 (Claim: `needsReviewReasons`, `supportOverride`, `anchor`), PID-00094 (`details`), PID-00052 (`linkedArtifactVersions`), PID-00046 (`Workflow.subject`), PID-00120 (Synthesis Agent gửi `anchor`). Đường dữ liệu `ManuscriptUsage` từ manuscript sang research chưa có; bổ sung khi làm hợp đồng manuscript (PID-00079). DDL tham chiếu (DEC-57) chưa có cột cho `validation`, `diagramType`, vị trí claim và `Workflow.subject`: luồng backend ghi DBQ khi hiện thực.
- Ticket cập nhật: PID-00114 (mục 5, S01, S06, S07, EC34, EC38, EC39, acceptance, brief, designs/notes). `dist/openapi.bundled.yaml` dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml` (lint `openapi.yaml`, `internal/*.yaml`, `events/asyncapi.yaml` sạch).
### Thay đổi trước — lỗi build, khôi phục, diff, nguồn revision cho PID-00115 (27/11/2026)

Theo “Phải sửa ở nguồn” của PID-00115 (mục 1, 3, 6, 7, 9; H11, H14, H16), chốt theo đề xuất, PO ủy quyền 26/11/2026.

- `components/schemas/manuscript.yaml#/BuildIssue`: danh mục `code` cho lỗi phổ biến (`unbalanced_braces`, `undefined_control_sequence`, `missing_file`, `missing_package`, `undefined_citation`, `shell_escape_disabled`, `path_outside_manuscript`, `timeout`, `memory_limit`, `infrastructure_unavailable`; MS-BUILD-001, MS-BUILDENV-001), mã ngoài danh mục hiện tiêu đề chung; thêm `params` (đối tượng chuỗi: `package`, `path`, `key`, `command`, `limit`, `reason`) để giao diện dựng câu theo ngôn ngữ giao diện (UX-MS-004, UX-I18N-002); `message` là thông báo gốc của compiler; `friendlyMessage` là gợi ý, có thể do agent, viết theo `Preferences.uiLanguage` lúc build. `code` vẫn là chuỗi. Dùng chung với `SandboxResult.issues` (`internal/schemas.yaml`). Phía backend: PID-00108 (sandbox-runner, manuscript).
- `FileChange.restoreFromRevisionId` (chỉ ghi): khôi phục file văn bản hoặc nhị phân về nội dung của revision cũ; `RevisionCreate` và `commitManuscriptChanges` mô tả khôi phục một file hoặc toàn bộ bản thảo bằng một revision mới (MS-REVISION-001). Phía backend: PID-00053.
- `DiffHunk`: mô tả quy ước unified diff cho `lines` và bốn số của dòng `@@`.
- `ManuscriptRevision.source`: giữ ba giá trị như PRD 18.1 và DDL `manuscript.sql` (CHECK của `source`); mô tả ghi chèn sơ đồ là `change_proposal` có `artifactVersionIds`, khôi phục là `direct_edit`. `manual_submission` của MS-REVISION-001 không thêm (là loại Artifact của research, chưa có luồng tạo revision; chờ PO).
- `components/schemas/project.yaml#/PendingAction.deepLink`: mô tả đường dẫn của `manuscript_change_proposal` là `/projects/{projectId}/manuscript?proposal={proposalId}` (PID-00115 mục 9, H11).
- Chưa sửa: ánh xạ citation tới claim tại vị trí và vị trí citation trong PDF (mục 2) vì cần mô hình dữ liệu mới (DBQ), chờ PO.
- Tương thích ngược: chỉ thêm trường tùy chọn và mô tả. Lint `openapi.yaml`, `internal/manuscript.yaml`, `events/asyncapi.yaml` sạch; `dist/openapi.bundled.yaml` dựng lại.
### Thay đổi trước — Google Scholar trong discovery và sửa nguồn của PID-00098, chốt theo đề xuất (PO ủy quyền 26/11/2026), 27/11/2026

Căn cứ: PRD 10 (DISC-SCHOLAR-003, DISC-SCHOLAR-004, DISC-AUTHOR-001), 15 (UX-REF-004, UX-SETTINGS-006), 18.1 (`Account.googleScholarDiscovery`, `Workflow.scholarSearch`, `DiscoveredResult.source`) viết ở PR #132; phiếu chốt cuối PH-01 (PC-05) nhóm II mục A (GS-A1–GS-A7) và GS-B11; hồ sơ PID-00098 mục 5 “Phải sửa ở nguồn” mục 1–12 (trừ mục 13 trùng DOI, chờ PO). Phần hợp đồng còn lại của PR #132 (việc “Việc hợp đồng còn lại” trong mô tả PR) trừ endpoint connector và kế hoạch công bố.

- Google Scholar trong discovery (PID-00098 mục 1): schema mới `GoogleScholarRunOption` (`enabled`, `searchLimit` 0–20), dùng ở `googleScholar` của `DiscoverySearchRequest` và `AuthorSearchRequest`; `Preferences.googleScholarDiscovery` (`enabled` mặc định `false`, `searchLimitPerRun` 0–20 mặc định 5); `Workflow.scholarSearch` (`limit`, `used`, `limitReached` với `reason` `run_limit` | `monthly_limit` và `pending`); `DiscoverySource.monthlyQuota` (`limit`, `used`, `resetsAt`); mô tả `DiscoverySource.role` (`primary`, `fallback`), `listDiscoverySources`, `startDiscoverySearch` (bỏ câu “tham số hạn mức thêm sau phiếu chốt PC-03”); `DiscoveredResult.source` thành enum `openalex` | `google_scholar`. `DiscoverySearchRequest.source` chỉ nhận nguồn `primary`: Google Scholar chọn bằng `googleScholar`, gửi `google_scholar` trả `400 validation_failed`. `updatePreferences` thêm UX-SETTINGS-006, DISC-SCHOLAR-003.
- Tìm theo tác giả (mục 2 vế b): `AuthorSearchRequest.source` bỏ `default: google_scholar`; không gửi thì tên tác giả dùng nguồn `primary`, URL hồ sơ dùng `google_scholar` (DEC-60, DEC-61); Google Scholar không dùng cho lần chạy mà request đòi `google_scholar` trả `400`. Vế a (bước chọn hồ sơ ứng viên qua prompt `choice`, PID-00098 H11) không vào hợp đồng: cách tạm, chờ PO.
- Trùng và lô nhập (mục 3, 4): `DiscoveredResult.duplicateOfReferenceId` mô tả mọi trạng thái duyệt; thêm `duplicateOfReferenceStatus`, `importState` (`workflowId`, `status` `queued` | `processing` | `created` | `duplicate` | `failed`, `error`, `updatedAt`); `listDiscoveredResults` thêm lọc `importWorkflowId`; mô tả `importDiscoveredResults` nêu cách đọc trạng thái từng mục.
- Nhập thủ công (mục 5): `ReferenceManualCreate` thêm `dois` (1–50 DOI) và `ris`; mọi cách nhập tối đa 50 mục mỗi lệnh; `errors[].input` nêu mục lỗi.
- Trang Reference (mục 6–8, 10): operation mới `getDiscoveredResult` (`GET /discovered-results/{discoveredResultId}`, truy vấn gốc, nguồn, lần tìm, lô nhập); `listAccountAuditEvents` thêm lọc `objectType`, `objectId`, `actorType`, `from`, `to` như `listProjectAuditEvents` (lịch sử reference); `Reference.bibtex` chỉ đọc; `ReferenceUsage.projects[].claimCount`; `listReferences` thêm `selectedInProject`.
- BibTeX key (mục 9): `ReferenceUpdate.bibtexKey` `deprecated`, giá trị khác key hiện tại trả `400 validation_failed` (LIB-METADATA-001).
- Khôi phục (mục 11): operation mới `restoreReference` (`POST /references/{referenceId}/restore`, `409 restore_window_expired` như `restoreProject`); `listReferences` thêm `deleted`; `Reference.purgeAfter`; mô tả `deleteReference` ghi xóa mềm 30 ngày (APR-08).
- `supportedFilters` (mục 12): giá trị là đúng tên khóa của `DiscoverySearchRequest.filters`: `title`, `author`, `keywords`, `yearFrom`, `yearTo`, khớp `FakeSourceAdapter` của `@sires/testing` (đã ở `main`) và mock của web.
- Tương thích: thêm trường, tham số và operation tùy chọn. Đổi nghĩa khi chưa có bên gọi hay hiện thực (`apps/library` chưa có discovery, import, approval): `DiscoverySearchRequest.source` chỉ nhận nguồn `primary`, `AuthorSearchRequest.source` bỏ mặc định `google_scholar`, `DiscoveredResult.source` thành enum, `supportedFilters` thành enum (giá trị trùng giá trị mà `FakeSourceAdapter` của `@sires/testing` đã khai; kiểm bằng `nx run-many -t typecheck -p @sires/contracts @sires/testing`), `ReferenceUpdate.bibtexKey` từ chối giá trị khác, `ReferenceManualCreate` giới hạn 50 mục. Không đổi `internal/*.yaml`, `events/asyncapi.yaml` (`searchSourcesTool` dùng chung `DiscoverySearchRequest`, `AuthorSearchRequest` nên nhận `googleScholar`).
- Chưa làm: endpoint connector Google Scholar và kế hoạch công bố (PC-05 nhóm II mục B); cách library biết hạn mức hiệu lực và ghi số lượt về `Workflow` (hợp đồng nội bộ, kiến trúc 3); DDL cho các trường cần lưu (`identity`: Preferences Google Scholar; `orchestration.workflow`: `scholarSearch`; `library.discovered_result`: `import_state`, `search_workflow_id`; `library.reference`: `deleted_at`). Ticket còn phải cập nhật mục 2.3 khi làm rõ: PID-00050, PID-00076, PID-00036, PID-00041, PID-00045, PID-00059, PID-00101.
- Ticket cập nhật: PID-00098 (mục 5 “Phải sửa ở nguồn” ghi đã sửa; phạm vi, slice theo hợp đồng mới). `dist/openapi.bundled.yaml` dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml` (lint `openapi.yaml`, 9 file `internal/`, `events/asyncapi.yaml` sạch); `index.html`: path 10 có 25 operation, tổng 135 path, 167 operation.

### Thay đổi trước — DEC-61, PO chốt 22/11/2026

- Chỉ đổi mô tả: `paths/10-academic-discovery-and-trusted-library.yaml` (`listDiscoverySources`) và `DiscoverySearchRequest.source` ghi Google Scholar chỉ dùng khi Researcher chọn, trong giới hạn lượt tìm mỗi phiên làm việc của agent, cho tài liệu OpenAlex không có (DEC-61, trả lời OQ-114). Không đổi schema, enum hay operation.
- Tham số hạn mức, `AuthorSearchRequest.source`, `DiscoverySource.role` và endpoint connector, kế hoạch công bố (DEC-61, trả lời OQ-115) sửa sau khi PO chốt [phiếu chốt PC-03](../tickets/sign-offs/PC-03-google-scholar.html).
- `dist/openapi.bundled.yaml` dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml`.

### Nguồn discovery theo DEC-60, PO chốt 22/11/2026

DEC-60 (sửa DEC-19) sau đánh giá thực tế 19–21/11/2026 (SPK-03, PID-00025): OpenAlex là nguồn discovery mặc định; Google Scholar kết nối qua SerpApi (dịch vụ trung gian theo hợp đồng), phía trước là module connector Google Scholar của SIRes; Semantic Scholar bỏ khỏi phạm vi.

- `paths/10-academic-discovery-and-trusted-library.yaml#/discovery/sources` (`listDiscoverySources`) và tag `Discovery` ở `openapi.yaml`: mô tả theo DEC-60.
- `components/schemas/library.yaml`: `examples` của `ReferenceMetadata.source` và `DiscoverySource.source` bỏ `semantic_scholar`, `openalex` đứng đầu.
- `internal/library.yaml`: mô tả `info` liệt kê lại source adapter.
- Ngoài `default` của `DiscoverySearchRequest.source`, chỉ đổi mô tả và `examples`: không đổi schema, enum hay operation; `source` vẫn là chuỗi.
- `DiscoverySearchRequest.source`: `default` đổi từ `google_scholar` sang `openalex` theo DEC-60 (1), thêm mô tả; chưa có bên gọi hay hiện thực nên không ảnh hưởng ai.
- Chưa đổi, chờ PO chốt OQ-114 (Google Scholar dùng thế nào khi OpenAlex mặc định): `default: google_scholar` của `AuthorSearchRequest.source` (trường `author` nhận cả URL hồ sơ Google Scholar) và enum `DiscoverySource.role` (`primary`, `fallback`). Tính năng liên kết hồ sơ Google Scholar, tổng hợp công bố, đăng báo cáo qua connector chưa có hợp đồng, chờ OQ-115.
- Ticket cập nhật: PID-00025 (H3), PID-00050 (tên, phạm vi, mục “Còn mở”).
- `dist/openapi.bundled.yaml` đã dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml` (lint `openapi.yaml`, `internal/library.yaml` sạch).

### Mô tả `getSession`, PO chốt 21/11/2026

PID-00012 H6 (header cho request do người dùng) và PID-00014 H1 (không header, gia hạn bằng `GET /auth/session`) mâu thuẫn; PO trả lời phiếu PID-00012 I10 theo phương án B (PID-00012 H11), cùng cách với PID-00014 H1.

- `paths/15-settings-and-sign-in.yaml#/auth/session` (`getSession`): mô tả thêm — web gọi mỗi lần điều hướng hoặc mở màn hình, không gọi theo chu kỳ; lời gọi được tính là thao tác của người dùng, gateway cập nhật `last_activity` và tính lại hạn không hoạt động 12 giờ (ADR-27, INT-OIDC-003-AC02); ngoài operation này chỉ lệnh ghi được chấp nhận gia hạn phiên; GET khác và lệnh ghi bị từ chối không gia hạn; không có header đánh dấu.
- Chỉ đổi mô tả: không đổi schema, tham số hay response; tương thích ngược. `parameters.yaml`, Quy ước chung và kiến trúc 10.2 giữ nguyên.
- Ticket cập nhật: PID-00012 (S13, P14, EC32, INT-OIDC-003-AC02), PID-00014 (mục “Phải sửa ở nguồn” ghi đã sửa).
- `dist/openapi.bundled.yaml` đã dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml` (lint sạch).

### Mã lỗi 415, 429, PO chốt 18/11/2026

QC độc lập PID-00001 (G4, `agent/execution/PID-00001/qc-report.md`): bộ lọc problem+json của `libs/ts/platform` phải trả `500 internal_error` cho lỗi 415 của Fastify (`Content-Type` không nhận) vì danh mục `ErrorCode` không có mã cho status này; gateway có rate limit (kiến trúc 3, 4) nhưng hợp đồng không có mã 429. PO chốt tên mã trong phiên.

- `components/schemas/common.yaml#/ErrorCode`: thêm `unsupported_media_type` (415) và `rate_limited` (429; cùng tên, cùng nghĩa với `ProviderErrorCode.rate_limited` nhưng là `Problem.code` của SIRes). Mô tả theo HTTP status cập nhật.
- `components/responses.yaml`: thêm `UnsupportedMediaType` (415) và `TooManyRequests` (429, header `Retry-After` số giây). Như `InternalError`, mọi operation có body (415) và mọi operation của `/api/v1` (429) có thể trả nên không khai ở từng operation.
- Tương thích ngược với client (chỉ thêm giá trị enum, thêm response). **Thư viện dùng danh mục đóng thêm hai mã trong cùng PR #31** (PO chốt 18/11/2026, ngoại lệ của quy tắc “PR hợp đồng không chạm mã” vì hai danh mục phải đổi cùng lúc với enum): `sires_common.errors.ErrorCode` (test `test_catalogs_match_contract` so đúng thứ tự với enum) và `ERROR_STATUS` của `libs/ts/platform` (`satisfies Record<ErrorCode, number>`). Cùng PR, hai thư viện gán mã mặc định theo status: 415 → `unsupported_media_type`, 429 → `rate_limited` (TS `DEFAULT_CODE_BY_STATUS`, `DEFAULT_TITLE_BY_STATUS`; Python `_HTTP_PROBLEMS`), nên lỗi 415 của Fastify không còn thành `500 internal_error` (đóng G4 của QC PID-00001).
- Ticket cập nhật mục 2.3: PID-00039 (khung rate limit), PID-00136 (rate limit đầy đủ).
- `dist/openapi.bundled.yaml` đã dựng lại bằng `npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml` (lint sạch); type công khai của `@sires/contracts` sinh từ file này.

### Metadata nhập từ BibTeX, RIS, PO chốt 18/11/2026

Parser BibTeX, RIS của library (PID-00024, H1) trả `ReferenceMetadata`, nhưng mục nhập tay có thể không có URL, DOI hay mã định danh trong khi `identifiers.sourceId`, `identifiers.url` đang bắt buộc với mọi nguồn.

- `components/schemas/library.yaml#/ReferenceMetadata`: hai trường này chỉ bắt buộc khi `source` không phải `bibtex` hay `ris` (`if`/`then`/`else`); mô tả ghi cách parser điền (`sourceId` = citation key hoặc thẻ `ID`, `url` = `url`/`UR` hoặc `https://doi.org/` + DOI); thêm `ris` vào `source.examples`.
- Nới ràng buộc, tương thích ngược với bên gửi; type sinh của `@sires/contracts` nay cho phép thiếu `sourceId`, `url`. Bundle `dist/openapi.bundled.yaml` dựng lại.

### Token khi service gọi tiếp trong Agent Run, PO chốt 16/11/2026

`knowledge.retrieveEvidence` (PID-00093) nhận token Agent Run nhưng phải gọi `library.getReferenceSelectionInternal` và `identity.getEmbeddingSettingsInternal`; hợp đồng chưa nói service trung gian dùng token nào (tickets OQ-110). Chỉ đổi mô tả, không đổi schema hay `x-callers`; tương thích ngược.

- `internal/schemas.yaml#/ServiceTokenClaims`: lời gọi lấy dữ liệu sẽ trả cho agent thì chuyển tiếp nguyên token Agent Run (service đích phải có trong `aud`, `agent-core` có trong `x-callers`); lời gọi phục vụ việc riêng của service trung gian thì service tự ký token `act.type = system` và tự áp `agentScope` lên kết quả.
- Ảnh hưởng: client token của PID-00003 (TS) và PID-00005 (Python) phải cho tự ký trong request Agent Run với loại lời gọi thứ hai.

### Danh mục mã lỗi problem+json, PO chốt 11/11/2026

PID-00001 S02 (bộ lọc problem+json) và PID-00005-AC02 cần danh mục mã để đạt NFR-OBS-005 ("100% lỗi trả về có mã thuộc danh mục"), nhưng `Problem.code` là chuỗi tự do và không có mã cho lỗi không khai báo. Chưa service nào trả lỗi theo hợp đồng, nên thu hẹp `code` thành enum ngay trong `0.1.0-mvp`.

- Schema mới `ErrorCode` (enum, danh mục đóng) gom mọi mã đang có trong hợp đồng và thêm `unauthenticated` (401), `forbidden` (403), `not_found` (404), `method_not_allowed` (405), `precondition_failed` (412), `payload_too_large` (413), `internal_error` (500), `service_unavailable` (503). `Problem.code` trỏ tới `ErrorCode`.
- Schema mới `FieldErrorCode` cho `Problem.errors[].code`: `required`, `invalid_type`, `invalid_format`, `too_small`, `too_big`, `invalid_value`, `unrecognized_field`. Thư viện nền ánh xạ lỗi của Zod, pydantic sang bộ này, không trả nguyên mã của thư viện.
- `components/responses.yaml`: mỗi response lỗi chung ghi mã cố định kèm ví dụ; thêm `MethodNotAllowed` (405) và `InternalError` (500, không lộ stack trace). Hai response này không khai ở từng operation; `internal/responses.yaml` thêm tham chiếu.
- Lỗi provider vẫn dùng `ProviderErrorCode` (8.6) trong payload riêng, không đặt vào `Problem.code`.

### Hợp đồng baseline DBQ-03, DBQ-04 và khóa ký token nội bộ, PO chốt 11/11/2026

Cổng PH-01 cần DBQ-03, DBQ-04 đã sửa vào hợp đồng. Chưa service nào phát hay nhận sự kiện, nên hai trường chuyển thành bắt buộc ngay trong `0.1.0-mvp` mà không cần phiên bản mới.

- DBQ-04: `EventEnvelope.aggregate` (`type`, `id`, `version`) bắt buộc ở mọi sự kiện; `version` = `row_version` của entity sau thay đổi, quy tắc cho entity không có phiên bản, `audit.recorded`, `data.purged`, `usage.recorded` ghi ở mô tả schema. Inbox chỉ lọc trùng theo `id`; bản sao `replica.*` bỏ bản có version không lớn hơn `source_version`. `reference.status_changed` thêm `metadataVersion` (bắt buộc) cho bản sao của manuscript.
- DBQ-03: sự kiện mới `usage.recorded` (knowledge → orchestration), báo usage của từng lô embedding khi index tài liệu; orchestration ghi `usage_ledger` với `source = embedding`, idempotent theo (`source`, `source_id`).
- `ServiceTokenClaims`: mỗi service một khóa ES256 trong KMS, `kid` = tên service, `sub` = `kid`; token `act = agent` chỉ do orchestration ký, token `act = researcher` ở endpoint `x-apr` chỉ do gateway ký (architecture 10.4). Endpoint `x-apr` nhận token gateway do orchestration chuyển tiếp (`aud` = chính service hoặc `orchestration`). `aud` nhận chuỗi hoặc mảng: token Agent Run có `aud` là mảng service được đọc.
- Token Agent Run giữ hạn ≤ 5 phút: `AgentRunControl` (phản hồi `heartbeatAgentRun`) thêm `serviceToken` tùy chọn để agent-core thay token.
- `audit.recorded`: `aggregate` là chính Audit Event (`audit_event`, id, `version = 1`).
- `InvalidServiceToken` (401) gồm cả token không đạt luật người ký (`sub` khác `kid`, token agent không do orchestration ký, token Researcher ở `x-apr` không do gateway ký).
- Thiếu `Idempotency-Key` trả `400 validation_failed`; khai `400` ở 39 operation có header này còn thiếu (30 công khai, 9 nội bộ). `PreconditionRequired` (428) chỉ còn cho thiếu `If-Match`, chưa khai ở operation nào (thuộc PID-00001).

### Hợp đồng cho RC-08 và tìm evidence, PO chốt 08/11/2026

Hai chỗ thiếu phát hiện khi lập ticket. Tương thích ngược, không đổi schema; là **Assumption** như phần còn lại của bộ này.

- `provider_connection.changed`: thêm `planning` vào `x-consumers` và `operations`, để Task tự tính lại RC-08 khi kết nối đổi trạng thái (trigger (b) của TASK-READINESS-001).
- `retrieveEvidence` nội bộ của `knowledge`: thêm `research` vào `x-callers`, để API công khai cùng tên chạy được khi Researcher tự tìm evidence (EVID-RETRIEVAL-001).

### Hợp đồng cho RC-05 theo yêu cầu PO (05/11/2026)

Readiness cần biết reference khai báo đã được chọn cho project và đã `Indexed` (RC-05, TASK-READINESS-001), nhưng `planning` chưa có đường đọc và chưa nhận sự kiện tương ứng. Thay đổi tương thích ngược, không đổi schema; là **Assumption** như phần còn lại của bộ này.

- `getReferenceSelectionInternal`: thêm `planning` vào `x-callers`.
- `project_reference.changed`, `reference.indexing_status_changed`: thêm `planning` vào `x-consumers` và `operations`; khi nhận thì tính lại RC-01–RC-08 của Task khai báo reference đó (trigger (b) của TASK-READINESS-001).
- Với `reference.indexing_status_changed`, `planning` lấy trạng thái từ `toState` của sự kiện, không đọc lại `library`, vì `library` nghe cùng sự kiện đó và không có thứ tự với `planning`.

### Sửa lỗi rà soát theo yêu cầu PO (01/11/2026)

- DEC-53 (PO chốt 01/11/2026): `POST /workflows/{workflowId}/pause` nhận cả `Waiting for User` → `Paused`; trạng thái khác trả `409 invalid_transition`. Việc quay lại `Waiting for User` khi tiếp tục mà prompt chặn còn Open là Assumption, chờ PO xác nhận.
- Provenance (18.3) có ở PlanVersion, Evidence, ChangeProposal, DiscoveredResult; `provenance.deliberation` cho Plan tham chiếu Deliberation Record hoặc mang nhãn `skipped` (ORCH-PLAN-001, ORCH-DELIB-001).
- Đồng bộ PRD 18.1/18.2: `AgentRunUsage` dùng chung cho API công khai và nội bộ (bỏ `estimatedCost`, `durationMs`; thêm `noData`, `extra`); `UsageTotal` chỉ cộng số liệu provider trả về, kèm số đếm để đối chiếu (NFR-USAGE-005); trường bắt buộc của AgentRun, Workflow (`idempotencyKey`, `lastCheckpointId`), InteractiveAgentPrompt (`purpose`), DeliberationPoint (`assumption`), DeliberationProposal (`estimatedAgentRuns`), TaskDefinition (`planVersionId`), BibliographyEntry, Build (`manuscriptId`); `projectId` bắt buộc ở Deliberation, DeliberationEntry, Evidence, Artifact; `decisionPromptId` chuyển lên `Deliberation`; enum `DeliberationRoundKind`, `ParticipantStatus`; `FindingContent {summary, points[]}`; `pointId` trong bất đồng của bản tổng hợp.
- `ProblemBrief` có `problemType`, `contextRefs`; endpoint nội bộ mới `openDeliberation` (mở phiên: Deliberation, Context Snapshot, entry `problem_brief` trong một giao dịch); quy tắc `DeliberationEntryWrite.deliberationId`; luồng “Analysis Agent thiếu cấu hình” dùng `PromptPurpose = deliberation_proposal` (PRD 18.2 không có giá trị riêng).
- Sự kiện: thêm `deliberation.entry_finalized`; `message.posted` phát cho cả tin của Orchestrator và được gateway đẩy SSE; orchestration nghe `project_reference.changed`, `reference.metadata_updated` (CTX-SNAPSHOT-001); `Event.type` của SSE là enum tên sự kiện có thật; `deliveryMode` chuyển sang operation binding; server RabbitMQ khai báo security (Assumption).
- `GET /workflows/{workflowId}/agent-runs` lọc theo `deliberationId`, `agent`, `instance`.
- Mã DEC và KPI chuyển khỏi `x-requirements` sang `x-decisions`, `x-kpis`.

### Agent Deliberation (DEC-47, DEC-48; 01/11/2026)

Phản ánh PRD 8.7 (Analysis Agent, ORCH-DELIB-001–005), 14.9 (CTX-SNAPSHOT-001, CTX-BOARD-001–003), UX-MONITOR-006/007, UX-SETTINGS-003, NFR-USAGE-005. Toàn bộ phần dưới là **Assumption** của biên soạn; service sở hữu Deliberation, DeliberationEntry, ContextSnapshot là orchestration (ADR-24 (Proposed)).

- Schema: `AgentName` thêm `analysis`, `AgentInstance` (`A`, `B`); `WorkflowType` thêm `deliberation`; `ArtifactType` thêm `deliberation_record`; mới `Deliberation`, `DeliberationDetail`, `DeliberationEntry`, `ContextSnapshot`, `DeliberationParticipant`, `DeliberationPoint`, `DeliberationLabel` và enum `ProblemType`, `DeliberationStatus`, `DeliberationEntryType`, `DeliberationEntryStatus`, `CritiqueKind`, `Confidence`, `PromptPurpose`. `AgentRun` có `instance`, `deliberationId`; `AgentModelAssignment` có `instance`, `sameModelWarning`; nhãn `deliberation` ở `Provenance`, `ContextItem`, `Message`.
- API công khai: `GET /projects/{projectId}/deliberations`, `GET /projects/{projectId}/deliberations/{deliberationId}`; Agent Models nhận `?instance=` cho `analysis`. Quyết định của Researcher (thảo luận/bỏ qua, chọn phương án) đi qua `POST /prompts/{promptId}/response` với `purpose` của prompt.
- API nội bộ orchestration: đọc board theo quyền xem theo vòng, ghi entry giữa Agent Run, xác nhận entry, đọc Context Snapshot; đầu ra `deliberation_entry` trong `AgentRunResult`; mã từ chối `draft_reference`.
- Sự kiện: `deliberation.started`, `deliberation.round_closed`, `deliberation.entry_added`, `deliberation.entry_finalized`, `deliberation.entry_retracted`, `deliberation.status_changed`, `context_snapshot.outdated`.

## Cấu trúc thư mục

Theo cấu trúc `docs/overview/`: một trang mục lục, các file nội dung đánh số theo mục PRD, thành phần dùng chung tách riêng.

| Đường dẫn | Vai trò | Tương ứng trong overview |
| --- | --- | --- |
| [index.html](index.html) | Mục lục API, bảng truy vết nhóm endpoint → mục PRD | `overview/index.html` |
| [openapi.yaml](openapi.yaml) | File gốc: info, quy ước, servers, security, tags, bảng paths (`$ref`) | — |
| `paths/NN-slug.yaml` | Path Item của từng mục PRD, cùng số và slug với `overview/sections/NN-slug.html` | `overview/sections/` |
| `components/schemas/*.yaml` | Schema theo domain, lấy từ mục 5 và 18 | mục 5, 18 |
| [components/parameters.yaml](components/parameters.yaml), [components/responses.yaml](components/responses.yaml) | Tham số và phản hồi lỗi dùng chung | — |
| `dist/openapi.bundled.yaml` | Bản gộp một file, sinh tự động — không sửa tay | — |
| [redocly.yaml](redocly.yaml), `.redocly.lint-ignore.yaml` | Cấu hình kiểm tra | — |
| `internal/<service>.yaml` | Hợp đồng REST nội bộ giữa các service (OpenAPI 3.1), một file mỗi service có endpoint nội bộ | architecture 3.3, 3.5 |
| [internal/schemas.yaml](internal/schemas.yaml), [internal/responses.yaml](internal/responses.yaml) | Schema dùng chung cho API nội bộ và payload message; lỗi riêng của API nội bộ | architecture 5, 10.4 |
| [events/asyncapi.yaml](events/asyncapi.yaml) | Sự kiện và lệnh qua RabbitMQ (AsyncAPI 3.0) | architecture 3.5, 6.4 |

File `paths/` hiện có: 07, 08, 09, 10, 11, 12, 13, 14, 15. Mục 15 chỉ gồm 15.12 Settings and Sign-in cùng 17.7 eTroy OIDC.
Các mục còn lại của PRD không sinh endpoint riêng; ràng buộc của chúng (16 NFR, 17 tích hợp, 18 dữ liệu) nằm trong quy ước chung và schema. Ngoại lệ: `GET /usage` (NFR-USAGE-002) đặt ở `paths/14-…` cạnh Agent Run, vì orchestration sở hữu usage (PC-07 F2).

## Quy ước

- **Base path:** `/api/v1`. Đổi phá vỡ tương thích tăng major (`/api/v2`).
- **Xác thực:** chỉ eTroy OIDC (authorization code). Backend là Relying Party, cấp cookie `sires_session`; lệnh ghi gửi `X-CSRF-Token` (riêng `POST /auth/logout` là form HTML, token ở trường `csrfToken` của body).
- **Ownership:** tài nguyên cấp project nằm dưới `/projects/{projectId}`; tài nguyên cấp tài khoản ở gốc (`/references`, `/provider-connections`, `/me/...`). Truy cập chéo tài khoản trả `404`.
- **Chuyển trạng thái:** endpoint hành động `POST …/{verb}` (approve, reject, activate, cancel…), không cho PATCH trường `status`. Mã chuyển Task ghi ở `x-transition` (T-01–T-19, PRD 9.8).
- **Idempotency:** header `Idempotency-Key` cho mọi lệnh có tác động (DATA-IDEMP-001).
- **Concurrency:** `ETag`/`If-Match` theo `rowVersion`; lệch trả `412` (DATA-CONC-001).
- **Tác vụ dài:** `202` + `Workflow`; theo dõi bằng `GET /workflows/{id}` hoặc SSE `GET /events`.
- **Lỗi:** `application/problem+json` với `code` thuộc danh mục `ErrorCode`, lỗi từng trường dùng `FieldErrorCode` (`components/schemas/common.yaml`); response lỗi dùng chung ở `components/responses.yaml`. Lỗi không khai báo trả `500 internal_error`.
- **Tên trạng thái:** giữ nguyên chuỗi của PRD (`In Progress`, `Pending Approval`…) để khớp mục 5/18.
- **Ngôn ngữ:** `summary`/`description` viết tiếng Việt; tên đường dẫn, trường, enum, `operationId` tiếng Anh.

### Extension truy vết

| Extension | Ý nghĩa |
| --- | --- |
| `x-requirements` | Mã requirement PRD mà operation phục vụ (ví dụ `TASK-TRIGGER-001`). Chỉ ghi mã requirement có trong `docs/overview/sections/`; không ghi DEC, KPI, OQ, ADR |
| `x-decisions` | Mã quyết định (`DEC-NN`, PRD 20.1) mà operation hoặc message phản ánh |
| `x-kpis` | Mã KPI (`KPI-NN`, PRD 16.9) mà operation cung cấp số liệu |
| `x-priority` | P0/P1 theo bảng Priority đã duyệt (DEC-44) |
| `x-apr` | Quyền phê duyệt độc quyền của Researcher (APR-01–APR-10, PRD 3.3) — agent không bao giờ gọi |
| `x-transition` | Mã chuyển trạng thái Task (PRD 9.8) |

## Phạm vi MVP

Có: mọi requirement chức năng mục 7–14 có tương tác người dùng, Settings/Sign-in và tích hợp eTroy OIDC.
P1 vẫn nằm trong MVP và được đánh dấu `x-priority: P1` (Dashboard, tìm kiếm toàn cục, tìm theo tác giả, export bản thảo, export audit trail…).

Không có endpoint công khai (chạy nội bộ trong Orchestrator/System): ORCH-DELEGATE-001, AGENT-HANDOFF-001, CTX-ROUTING-001.
ORCH-CONFLICT-001 hiển thị qua prompt `choice`; SYN-REVIEW-001 chạy trong workflow `task_execution` và cho ra Artifact `synthesis`.

Ngoài MVP: thành viên/chia sẻ project (OWN-06), custom agent (FUT-04), provider khác ba provider đã chốt (FUT-05), thông báo ngoài ứng dụng, xóa tài khoản và export toàn project (NFR-RET-004/005 — bổ sung khi PO nâng ưu tiên).

## Kiểm tra và xem tài liệu

Kiểm tra (cần mạng để tải Redocly CLI lần đầu):

```bash
npx @redocly/cli@2.11.1 lint openapi.yaml
```

Gộp thành một file sau mỗi lần sửa:

```bash
npx @redocly/cli@2.11.1 bundle openapi.yaml -o dist/openapi.bundled.yaml
```

Xem dạng Swagger UI hoặc Redoc (chạy server cục bộ để `$ref` tương đối được phân giải):

```bash
npx @redocly/cli@2.11.1 preview-docs openapi.yaml
```

Hoặc mở `dist/openapi.bundled.yaml` trong https://editor.swagger.io.

## Hợp đồng nội bộ (architecture v0.2)

Backend chia thành nhiều service (architecture mục 3, ADR-17–ADR-20). API công khai ở trên do gateway định tuyến tới service sở hữu; giữa các service dùng hai loại hợp đồng:

| File | Service | Endpoint chính |
| --- | --- | --- |
| [internal/identity.yaml](internal/identity.yaml) | identity | resolve tài khoản OIDC, cấu hình agent cho readiness (Analysis Agent theo instance), tùy chọn agent, ngưỡng kiểm chứng, embedding, danh mục model, envelope API key, báo lỗi provider |
| [internal/orchestration.yaml](internal/orchestration.yaml) | orchestration | `start` / `heartbeat` / `result` / `failure` của Agent Run, Context Item cho lắp ráp context, mở prompt thay service khác, mở phiên thảo luận, Deliberation Board và Context Snapshot |
| [internal/agent-core.yaml](internal/agent-core.yaml) | agent-core | agent registry, kiểm tra kết nối provider |
| [internal/workspace.yaml](internal/workspace.yaml) | workspace | context project, danh bạ project cho Global Assistant, tin nhắn gần đây, ghi tin của Orchestrator, tìm kiếm |
| [internal/planning.yaml](internal/planning.yaml) | planning | context Task, baseline, ghi Plan Version Draft, readiness ngữ nghĩa, tìm kiếm |
| [internal/library.yaml](internal/library.yaml) | library | tool `search_sources`, ghi đề xuất reference, tra cứu reference, selection của project, vị trí nội dung PDF, tìm kiếm |
| [internal/research.yaml](internal/research.yaml) | research | ghi evidence, claim, artifact version, kết quả kiểm chứng; context bundle; trạng thái cho readiness; tool Mermaid; KPI-01; tìm kiếm |
| [internal/manuscript.yaml](internal/manuscript.yaml) | manuscript | context bản thảo, ghi Change Proposal (cổng citation), kết quả build từ sandbox-runner, KPI-02 |
| [internal/knowledge.yaml](internal/knowledge.yaml) | knowledge | truy xuất lai, đọc chunk, kiểm tra quote |

gateway, audit và sandbox-runner không mở endpoint nội bộ: gateway chỉ gọi đi; audit và sandbox-runner chỉ nhận message (audit gọi `/internal/kpi/*` của research và manuscript).

### Quy ước nội bộ

- **Không qua Internet:** server là DNS nội bộ Kubernetes (`http://<service>.sires.svc.cluster.local:8080`); không có Ingress. Đường dẫn bắt đầu bằng `/internal/`.
- **Xác thực:** `Authorization: Bearer <token nội bộ>` — JWT ký bằng KMS, hạn ≤ 5 phút, nội dung theo `internal/schemas.yaml#/ServiceTokenClaims` (ADR-20). Chỉ gateway phát token actor Researcher; token của Agent Run luôn có actor agent và `agentScope`. Service nhận request Agent Run mà gọi tiếp: chuyển tiếp token Agent Run khi lấy dữ liệu trả cho agent, tự ký `act.type = system` khi phục vụ việc riêng (PO 16/11/2026).
- **`x-callers`:** danh sách service được phép gọi operation; service khác nhận `403 caller_not_allowed`. Entity ngoài phạm vi tài khoản hoặc phạm vi agent vẫn trả `404`.
- **Ghi đầu ra của agent:** body có `meta: AgentWriteMeta` (agentRunId, outputIndex, provenance); `Idempotency-Key` = `agentRunId:outputIndex`; phản hồi `WriteAck`. Mục không hợp lệ nằm trong `rejected`, không làm hỏng cả lô (architecture 5.8).
- **Context bundle:** mọi API đọc cho Context Assembler trả `ContextBundle` gồm mục có `TypedRef` có phiên bản và lớp context (PRD 14.2), để ghi context manifest.
- **Không bao giờ trả API key dạng rõ:** identity chỉ trả envelope mã hóa cho agent-core và knowledge (ADR-10).
- Extension giữ như API công khai: `x-requirements`, `x-decisions`, `x-kpis`; thêm `x-callers`. Message trong AsyncAPI có `x-producer`, `x-consumers`, `x-requirements` (thêm `x-decisions` khi cần).

### Sự kiện và lệnh

[events/asyncapi.yaml](events/asyncapi.yaml): exchange `sires.events` (topic, routing key = `type`, thêm đoạn con trạng thái đích với sự kiện đổi trạng thái), queue lệnh `agent.run`, `knowledge.index`, `sandbox.build`, phản hồi `sandbox.reply.research`, stream `sires.stream`. Vỏ chung `EventEnvelope` (id = id dòng outbox, `aggregate.version` để bỏ bản cũ). Phần `operations` liệt kê service nào phát và nghe message nào.

Kiểm tra:

```bash
npx @redocly/cli@2.11.1 lint internal/identity.yaml internal/orchestration.yaml internal/agent-core.yaml internal/workspace.yaml internal/planning.yaml internal/library.yaml internal/research.yaml internal/manuscript.yaml internal/knowledge.yaml
```

```bash
npx @redocly/cli@2.11.1 lint events/asyncapi.yaml
```

## Quy tắc cập nhật

1. Sửa PRD trước; spec theo sau. Khi lệch, PRD là chuẩn (thứ tự ưu tiên 1.4).
2. Endpoint mới đặt trong file `paths/` của mục PRD chứa requirement chính, thêm dòng vào `paths:` ở `openapi.yaml` và bảng ở `index.html`.
3. Mỗi operation có `operationId`, `tags`, `x-requirements`, `x-priority`; thêm `x-apr` nếu là phê duyệt. Không gắn milestone (DEC-49).
4. Chạy lint và bundle; cập nhật nhật ký trong [../docs_context.md](../docs_context.md).
5. Endpoint nội bộ đặt trong `internal/<service sở hữu dữ liệu>.yaml`, có `x-callers`; sự kiện mới thêm message vào `events/asyncapi.yaml` cùng `operations` của service phát và service nghe. Đổi phá vỡ: thêm phiên bản mới, giữ bản cũ tới khi mọi bên gọi/nghe chuyển xong (architecture 3.6).

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../LICENSES.md).
