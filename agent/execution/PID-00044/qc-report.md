# PID-00044 — Báo cáo QC độc lập

**Kết luận mới nhất:** Đạt QC mã nguồn cục bộ — 0 CRITICAL, 0 HIGH, 0 MEDIUM; còn 3 LOW về đồng bộ hồ sơ và lựa chọn hiện thực (Lần 1, 10/12/2026). Lỗi HIGH về Workflow `Created` trong review trước đã được khắc phục. Chưa xác nhận Secret của môi trường triển khai thật.

- **Ticket:** [PID-00044](../../../docs/tickets/issues/PID-00044/index.html)
- **PR:** [#187](https://github.com/toilatrung/sires/pull/187) → `develop`.
- **Kết quả của Dev:** [report.md](report.md), [implement.md](implement.md), [self-qc.md](self-qc.md).

QC độc lập chỉ ghi file này; không sửa mã ứng dụng, migration, `docs/` hoặc báo cáo của Dev. Số lần trong file là phiên QC của congminh1705; không đổi số các lần Self-QC hay các review trước trên PR.

## Lần 1 — 10/12/2026 · spec-converge-skill

Người chạy: **congminh1705**.

- Nhánh: `workspace/pid-00044-project-lifecycle`.
- Commit QC: **`5baf463a63f2079e7c621da3b29adeb4bebed2c8`**. Đã đối chiếu SHA với head PR trước và sau kiểm tra; PR vẫn mở, đúng nhánh.
- Worktree: `D:/sires/.sires/worktrees/pid-00044`; checkout chính vẫn ở `develop`.
- Môi trường: Windows, Node `v24.22.3`, pnpm `10.34.9`; Docker `29.6.1` trong WSL distro `Ubuntu`, Windows Testcontainers nối qua `tcp://127.0.0.1:2375`.
- Nguồn đối chiếu: PRD mục 7, 18.2; public/internal API Workspace, AsyncAPI; DDL Workspace; ticket, scope EC01–EC24, acceptance 23 dòng, spec O1–O13/B1–B7 và S01–S07. Báo cáo Dev là lời khai để xác minh. Review trước của PO: [yêu cầu sửa HIGH](https://github.com/toilatrung/sires/pull/187#pullrequestreview-6238627864).

### Khoảng trống

| Mã | Nguồn | Loại | Mức | Bằng chứng | Việc cần làm |
| --- | --- | --- | --- | --- | --- |
| G1 | O12, S07, EC19; quyết định bổ sung `workflow.created` sau review PO | partial | LOW | `apps/workspace/src/workflow-replica/workflow-replica.ts:48` đã nghe sự kiện tạo; `docs/api-design/events/asyncapi.yaml:820` ở commit QC vẫn chỉ có `x-consumers: [planning]`, payload sự kiện tạo chưa bắt buộc `projectId`; `specs/index.html`, `scope.html`, S07 vẫn mô tả nguồn cũ. [PR #198](https://github.com/toilatrung/sires/pull/198), head `dd736b098454dd59a905f1e190601851e5d14c75`, đang mở, chưa merge lúc QC. | PO hoàn tất và đồng bộ PR #198 theo quyết định đã ghi. Không yêu cầu gỡ cơ chế nghe sự kiện đã sửa đúng chức năng. Kiểm lại binding/type và test nếu hợp đồng đổi khi đồng bộ. |
| G2 | EC01, EC11, S02, S03; thứ tự ưu tiên hợp đồng và chốt review PO | contradicts | LOW | `specs/scope.html:59` ghi thiếu If-Match → 400, `:69` ghi token sai loại ở APR → 403; mã và test thực tế trả 428 và 401. `projects/projects.service.ts:168` dùng `assertIfMatch`; `projects/projects.controller.ts:78`/`:89` dùng `@ApprovalEndpoint`. `components/responses.yaml:94` quy định 428. PO đã nêu cần đồng bộ hai mã trong review. | Đồng bộ hồ sơ theo 428/401; bổ sung các response còn thiếu của `updateProject` trong hợp đồng khi PO duyệt. Không đổi code về mã cũ của hồ sơ. |
| G3 | S02/O7 — lựa chọn `IdempotencyModule` | contradicts | LOW | `specs/slices/S02-projects-crud.html:35` yêu cầu gắn `IdempotencyModule`; `projects/projects.service.ts:332`–`:347` gọi `runIdempotent` trực tiếp, đưa cả projectId vào nội dung so khớp. Lý do đã ghi trong `implement.md`, `report.md`; test khác project/cùng khóa và replay đạt. | PO xác nhận lựa chọn kỹ thuật và đồng bộ câu chữ S02. Giữ hành vi băm projectId, không làm mất chống gửi lại hay header. |

Đây là các điểm đã được Dev công khai, không phải ba lỗi runtime mới. Không phát hiện lệch đường dẫn Output bắt buộc hay khoảng trống CRITICAL/HIGH/MEDIUM trong mã hiện tại.

### AC

Các dòng dưới đều **đạt phần Workspace** qua lần chạy độc lập 105/105 test. Mức kiểm: ứng dụng/HTTP và PostgreSQL với vai trò `_app`/`_system` thật; broker RabbitMQ thật ở suite sự kiện/bản sao. Token do test ký, sự kiện Workflow do test phát thay gateway/orchestration thật. Suite `projects.spec.ts` dùng cổng Workflow giả; `workflow-replica.spec.ts` kiểm cổng thật. Không suy kết quả hội tụ liên service hay staging từ các test này.

Đường dẫn test rút gọn dưới `apps/workspace/src/`.

| AC | Trạng thái | Test/bằng chứng chính |
| --- | --- | --- |
| PID-00044-AC01 | Đạt | `projects/projects.spec.ts` — sửa project Archived; Research Context của project Archived; mở lại project Archived. Không đổi/version/outbox khi bị từ chối; mở lại có đúng một sự kiện. |
| PID-00044-AC02 | Đạt | `projects/projects.spec.ts` — khôi phục quá hạn và trong hạn; đúng mốc purgeAfter là hết hạn. |
| DATA-STATE-001-AC03 | Đạt | Cùng ca khôi phục: +5 ngày về Archived; +31 ngày bị từ chối, không có trong danh sách đã xóa. |
| PROJ-CRUD-001-AC01 | Đạt | `projects/projects.spec.ts` — tạo project: 201, Location/ETag, project/context v1/conversation nguyên tử, actor, hai sự kiện và audit. |
| PROJ-CRUD-001-AC02 | Đạt | `projects/projects.spec.ts` — thiếu câu hỏi nghiên cứu: 400 và không tạo dữ liệu. |
| PROJ-CRUD-001-AC03 | Đạt | `projects/projects.spec.ts` — đọc lại sau khi tạo bằng token mới của cùng tài khoản. |
| PROJ-CRUD-001-AC04 | Đạt | `projects/projects.spec.ts` — token agent không tạo được project. |
| PROJ-CRUD-002-AC01 | Đạt | `projects/projects.spec.ts` — đổi tên ghi audit: tăng rowVersion, audit chứa tên cũ/mới. |
| PROJ-CRUD-002-AC02 | Đạt | `projects/projects.spec.ts` — sửa project Archived trả 409. |
| PROJ-CRUD-003-AC01 | Đạt | `workflow-replica/workflow-replica.spec.ts` — Created/Running/Paused/Interrupted chặn lưu trữ; bổ sung ca chỉ có `workflow.created`. |
| PROJ-CRUD-003-AC05 | Đạt | `projects/projects.spec.ts` — xóa mềm ẩn project; `projects/internal.spec.ts` — project đã xóa không hiện. Hạn 30 ngày, danh sách deleted, sự kiện deleted. |
| PROJ-CRUD-003-AC06 | Đạt | `projects/projects.spec.ts` — khôi phục sau 10 ngày: về Active, context và conversation giữ nguyên. |
| PROJ-CRUD-003-AC08 | Đạt | `workflow-replica/workflow-replica.spec.ts` — Waiting for User chặn xóa; kết thúc thì cho phép. |
| NFR-RET-002-AC01 | Đạt | `projects/projects.spec.ts` — khôi phục ngay sau khi xóa, giữ mọi version Context và Conversation. |
| PROJ-CONTEXT-001-AC01 | Đạt | `projects/projects.spec.ts` — Research Context v2 sang v3: bản cũ bất biến, trỏ bản mới, changedFields và thứ tự danh sách đúng. |
| NFR-ISOL-001-AC01 | Đạt | `projects/projects.spec.ts` — project của tài khoản khác trả 404 giống không tồn tại; RLS thật. |
| DATA-IDEMP-001-AC01 | Đạt | `projects/projects.spec.ts` — Idempotency-Key lặp; Idempotency-Key của lưu trữ và xóa. Replay không tạo thêm dữ liệu; khác body/project trả 422. |
| WS-CHAT-001-AC01 | Đạt | `projects/internal.spec.ts` — directory không có nội dung; chỉ projectId/name/status/lastActivityAt. |
| CTX-ISOLATION-001-AC01 | Đạt | `projects/internal.spec.ts` — bundle project tài khoản khác: 404 và audit từ chối được commit. |
| CTX-ISOLATION-001-AC02 | Đạt | `projects/internal.spec.ts` — bundle chỉ của project trong token; kiểm agentScope và token planning. |
| CTX-ASSEMBLY-001-AC01 | Đạt | `projects/internal.spec.ts` — entry có tham chiếu có phiên bản; Research Context v3 có ref.version 3. |
| WS-SEARCH-001-AC01 | Đạt | `projects/internal.spec.ts` — tìm theo tài khoản; không trả project tài khoản khác. |
| WS-SEARCH-001-AC02 | Đạt | `projects/internal.spec.ts` — tìm trong project; bỏ bộ lọc thì trả các project cùng tài khoản khớp tên/mô tả. |

### Edge case và Output

- **EC01–EC24:** đã đối chiếu mã và các test tương ứng. EC01/EC11 đạt hành vi theo hợp đồng/guard hiện hành, còn lệch câu chữ ở G2. EC24 của `workflow.status_changed` vẫn bỏ qua, log định danh và ack khi thiếu projectId/toState; không nhầm với fallback của `workflow.created` đã được bổ sung.
- **EC19, lỗi HIGH cũ:** suite bản sao đạt **15/15**, gồm chỉ có `workflow.created` chặn cả archive/delete; version tạo là 3 được giữ đúng; sự kiện tạo đến muộn không ghi đè trạng thái mới; sự kiện trùng/cũ bị bỏ; 5 trạng thái hoạt động chặn, 3 trạng thái kết thúc không chặn; giá trị toState lạ không ghi hỏng bản sao.
- **Fallback thiếu projectId:** ghi UUID nil, chặn mọi project của cùng tài khoản, tài khoản khác không bị chặn (RLS); status_changed đầu tiên gán lại project thật, sự kiện kết thúc giải phóng chặn. Có hai test chuyên biệt và smoke độc lập từ bản build. Đây là đánh đổi đã ghi rõ trong execution; không phải cách suy ra project thật. Workflow thiếu projectId mà kẹt ở Created có thể chặn cả tài khoản tới khi có cập nhật hợp lệ.
- **O1–O9, O11–O13/B1–B7:** đường dẫn module/test/config/README/migration đúng spec. Test migration so với DDL, RLS/quyền thật, trigger/state machine, rollback, outbox/relay và shutdown đều đạt. Không dùng bản giả “luôn 0” cho ứng dụng thật; hook vòng đời chạy cùng giao dịch, rollback khi hook lỗi.
- **O10/S06:** values hiện có dùng chart chung; chỉ có envFrom khi truyền secretName. Đọc templates và README đã xác nhận đường cấu hình. Helm không có trên PATH máy QC; không ghi lệnh render cục bộ là đạt. Job CI `helm` và image Workspace trên đúng SHA đều success. Smoke bản build dưới đây không thay cho Helm/Secret/cluster thật.

### Lệnh đã chạy

| Lệnh/kiểm tra | Kết quả thực tế |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile` | Thoát 0; lockfile không đổi. |
| `pnpm.cmd nx run-many -t lint typecheck test build --projects=@sires/workspace --skip-nx-cache --outputStyle=static` | Thoát 0; cả bốn target đạt, test **12 file, 105/105**, có PostgreSQL/RabbitMQ thật. Các task phụ thuộc cần thiết cũng đạt. |
| `node D:/sires/.sires/qc-pid44-smoke.cjs` | Thoát 0; script QC nằm ngoài Git. Chạy **built AppModule** với NODE_ENV=production, JWKS tạm, không dùng dev seed; DB và broker dùng Testcontainers riêng. Migration lần đầu áp 4, lần hai áp 0; health 200; thiếu token 401; tạo project 201. Phát workflow.created thiếu projectId qua RabbitMQ → archive/delete 409; phát Cancelled → archive 200. Dùng lại khóa của lần bị 409 thành công sau khi hết chặn; replay trả cùng body. Tài nguyên tạm đã đóng sau kiểm tra. |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00044 --result` | Kết quả đủ, 0 cảnh báo. |
| `node scripts/development/check-tracks.mjs --base origin/develop` | Thoát 0; `tracks touched: docs, repo, workspace`. Không coi thay đổi DDL/database được H14 cho phép là vượt luồng. |
| `node scripts/docs/add-license.mjs --check` | Thoát 0; 0 file thiếu thông báo giấy phép. |
| `node scripts/docs/update-index.mjs --check` | Thoát 0; chỉ mục và taskboard khớp, 164 PID. |
| `git diff --check` | Đạt. |
| `helm template infra/helm/sires-service -f apps/workspace/deploy/values.yaml` | **Không chạy được cục bộ:** máy QC không có lệnh helm trên PATH. CI `helm` trên đúng SHA success, [job](https://github.com/toilatrung/sires/actions/runs/48469449833/job/148891067276). |
| `pnpm nx affected -t lint typecheck test build` toàn repo | Không chạy lại cục bộ; đã chạy bốn target Workspace và kiểm CI đúng SHA. Job `typescript` success, bước run-many lint/typecheck/test/build success theo workflow của commit; [job](https://github.com/toilatrung/sires/actions/runs/48469449833/job/148889832212). Không suy kết quả CI từ report Dev. |
| CI head `5baf463a` | Các check trả về completed/success, gồm build, tracks, docs, typescript, contracts, contract-test, asyncapi-payload, helm, images Workspace. [Build](https://github.com/toilatrung/sires/actions/runs/48469449833/job/148892005192), [image Workspace](https://github.com/toilatrung/sires/actions/runs/48469449833/job/148889832315). |

Log cục bộ ngoài Git: `.sires/qc-pid44-install.log`, `.sires/qc-pid44-nx.log`, `.sires/qc-pid44-smoke.log` ở checkout chính. Không đưa URL chứa mật khẩu, khóa riêng hoặc Secret vào báo cáo.

### Lệch với Self-QC

- Xác minh độc lập con số mới nhất **105/105** ở Self-QC Lần 4; không dùng con số 103/103 trong PR body cũ làm kết quả cuối.
- Lỗi HIGH Created của review PO đã đóng về mặt mã và kiểm thử. Cơ chế hiện tại **không bỏ qua** workflow.created thiếu projectId như mô tả cũ trong một đoạn report Lần 3; phần cơ chế bổ sung phía sau và Self-QC Lần 4 mới phản ánh đúng mã.
- G3/G4 MEDIUM của bảng Self-QC đầu là mâu thuẫn 428/401 với hồ sơ. QC này xếp LOW cho việc đồng bộ tài liệu, vì contract/guard và review PO đã chỉ ra hành vi cần giữ; không yêu cầu sửa mã theo hồ sơ cũ.
- Report Dev còn ghi một test web đỏ khi chạy affected trước đó. Trên SHA QC hiện tại, CI `typescript` và `build` success. Không khẳng định đã tự chạy lại web cục bộ.
- Đồng ý lý do dùng runIdempotent trực tiếp; vẫn ghi G3 để PO xác nhận khác thiết kế được yêu cầu, không coi đây là thiếu idempotency.

### Giới hạn kiểm chứng và việc triển khai

1. **Secret thật chưa xác minh:** không có bằng chứng của phiên này rằng Deployment Secret có DATABASE_APP_URL, DATABASE_SYSTEM_URL, RABBITMQ_URL, SERVICE_AUTH_PUBLIC_KEYS; Migration Job Secret có DATABASE_MIGRATOR_URL. Cần người giữ môi trường xác nhận secretName/migration.secretName được truyền. Mặc định của chart là chuỗi rỗng. Đây là điều kiện review PO yêu cầu trước nghiệm thu triển khai, không được coi smoke tạm là đã hoàn tất.
2. Không chạy lại `pnpm local:up`, `local:migrate`, `local:services --check` trên stack dùng chung; thay bằng suite tích hợp và smoke built AppModule trên DB/broker riêng. Không build lại Docker image hay kiểm cluster thật trong phiên này; CI image đúng SHA đạt, không lấy smoke image cũ của Dev làm kết quả tự chạy.
3. Bản sao có độ trễ: archive/delete chỉ thấy sự kiện đã commit vào replica. Sự kiện chưa được xử lý/commit có thể chưa chặn được. Đây là giới hạn của H1, đã được Dev ghi `report.md` mục 6; việc nghe Created sửa lỗ hổng bỏ qua sự kiện tạo, không tạo bảo đảm giao dịch phân tán. Không tuyên bố đã đóng giới hạn này.
4. Không kiểm giao diện (ticket không có UI), purge sau 30 ngày/PID-00138, hết hạn Pending Action/PID-00064, load test/PID-00055 hoặc hội tụ với gateway/OIDC/orchestration thật. Staging hoãn theo DEC-70.

### Việc còn lại, theo thứ tự phụ thuộc

1. PO hoàn tất đồng bộ hợp đồng/hồ sơ qua PR #198 và EC01/EC11 (G1, G2); kiểm lại phần thay đổi khi đưa vào nhánh PR #187.
2. PO xác nhận runIdempotent thay IdempotencyModule, cập nhật câu chữ S02 khi duyệt (G3).
3. Người giữ môi trường xác nhận các Secret và chạy smoke trên cấu hình triển khai thực theo yêu cầu review PO; lưu bằng chứng không chứa giá trị Secret.

### Đề xuất cho PO

Mã PID-00044 hiện không còn CRITICAL/HIGH; **đạt QC cục bộ, có thể xem xét merge về mặt chức năng mã nguồn**. Hoàn tất các điểm đồng bộ LOW và điều kiện Secret/smoke của review trước trước khi tuyên bố nghiệm thu triển khai. Không thay đổi kết luận này thành “đã kiểm Secret thật” hoặc “đã hội tụ toàn hệ thống”. Nếu head PR thay đổi sau SHA nêu trên, kiểm lại phần thay đổi trước nghiệm thu.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
