# PID-00046 — Báo cáo QC độc lập

**Kết luận mới nhất:** Còn việc — 0 CRITICAL, 1 HIGH (G1), 1 MEDIUM (G2), 0 LOW (Lần 1, 10/12/2026, PR #199, commit 921b3050b9c37c051867490826c9559a5d564428). Chưa thể nghiệm thu. Suite orchestration 34/34 và hai suite web 53/53 đạt; kiểm độc lập bổ sung phát hiện thiếu fallback checkpoint và snapshot savedOutputRefs chưa đầy đủ.

- **Ticket:** [PID-00046](../../../docs/tickets/issues/PID-00046/index.html)
- **PR:** [#199](https://github.com/toilatrung/sires/pull/199)
- **Kết quả của Dev:** [report.md](report.md), [implement.md](implement.md), [self-qc.md](self-qc.md)

QC chỉ tạo báo cáo này, không sửa code, docs hoặc hồ sơ Dev.

## Lần 1 — 10/12/2026 · spec-converge-skill — PR #199

Người chạy: congminh1705. Nhánh `orchestration/pid-00046-workflow-engine`, commit `921b3050b9c37c051867490826c9559a5d564428`. Đã xác minh head PR #199 qua GitHub API lúc bắt đầu và trước khi chốt phát hiện. QC trong Git worktree `D:/sires/.sires/worktrees/pid-00046`; working tree sạch trước QC.

Nguồn ý định gồm ticket, spec 7 mục, scope/acceptance, S01–S03, PC-09 C2/C3/C5, PRD CTX-RECOVERY-001 và WF-06, kiến trúc 5.4–5.5, OpenAPI sáu operation Workflow, AsyncAPI workflow.created/workflow.status_changed và DDL orchestration. Các trạng thái “chưa làm” ở bảng phụ thuộc cũ được đối chiếu với trạng thái Sẵn sàng của ticket và mã nền hiện hữu; không dùng chúng để kết luận thiếu triển khai.

### Khoảng trống

| Mã | Nguồn (AC, O, B, nguyên tắc) | Loại | Mức | Bằng chứng (file:dòng) | Việc cần làm |
| --- | --- | --- | --- | --- | --- |
| G1 | CTX-RECOVERY-001, WF-06.E1; S03, O1/O3, B3/B5/B7 | missing | HIGH | `docs/overview/sections/14-shared-context-and-orchestration-architecture.html:289` yêu cầu checkpoint gần nhất hỏng thì dùng checkpoint trước và báo phần mất. `apps/orchestration/src/engine/workflow-engine.service.ts:273` chỉ tìm checkpoint có id bằng last_checkpoint_id và consistent; `:274` trả invalid_transition nếu không có. Probe PostgreSQL có checkpoint sequence 1/2 consistent=true, sequence 3 consistent=false và last_checkpoint_id trỏ sequence 3: continue trả 409 invalid_transition, không chọn sequence 2 | Tìm checkpoint nhất quán gần nhất có thể dùng khi checkpoint hiện tại không dùng được; trả/ghi rõ phần mất theo nguồn. Thêm test fallback khi vẫn có checkpoint cũ hợp lệ, giữ điều kiện chỉ giao Agent Run sau quyết định Researcher và không chạy lại bước đã hoàn tất ngoài yêu cầu khôi phục. |
| G2 | CTX-RECOVERY-001 về snapshot; kiến trúc 5.4; S01/S03, O1/O3, B1/B3/B7 | partial | MEDIUM | `docs/architecture/sections/05-workflow-engine-and-orchestration.html:47` định nghĩa checkpoint là snapshot trạng thái mọi bước và tham chiếu đầu ra đã đăng ký. `workflow-engine.service.ts:331` lấy refs của riêng Run vừa xong; `:342` ghi nguyên mảng này vào saved_output_refs dù step_statuses chụp mọi bước. Probe hoàn tất bước 1 với output A, bước 2 với output B: Step giữ [A], [B] nhưng lastCheckpoint.savedOutputRefs chỉ [B] | Chụp đủ các tham chiếu đầu ra đã lưu của các bước thuộc checkpoint, giữ ref/version và snapshot bất biến. Thêm test hai bước có đầu ra khác nhau rồi gián đoạn/đọc checkpoint; không chỉ kiểm lastCheckpointId tồn tại. |

G1 chặn nhánh Recovery khi checkpoint mới nhất không nhất quán; chưa kết luận mọi lần Recovery đều lỗi. G2 không phải bằng chứng mất artifact hoặc mất output_refs trong bảng Step: probe xác nhận chúng vẫn còn, nhưng snapshot trả trong lastCheckpoint thiếu tham chiếu của bước trước.

### Tái hiện độc lập ngoài suite hiện có

Hai probe dùng đúng WorkflowEngineService đã build từ head PR, dispatch stub cùng giao thức với engine.spec.ts, PostgreSQL Testcontainers riêng, vai trò app/system và migration của PR. Không sửa source hoặc trigger; dữ liệu thử được tạo trong database/container test và container đã dọn sau probe. Bộ nạp TypeScript chỉ dùng để gọi database testkit có sẵn, không thay logic engine. Script chạy trong bộ nhớ; log cục bộ `.sires/qc-pid46-recovery-probes.log` ở checkout chính.

**G1 — fallback checkpoint:**

1. Tạo Workflow ba bước, hoàn tất hai bước, mỗi bước tạo checkpoint nhất quán.
2. Cho bước 3 Running mất heartbeat rồi sweep để Workflow Interrupted.
3. Mô phỏng checkpoint mới nhất không dùng được bằng cách INSERT thêm checkpoint sequence 3, consistent=false và cập nhật last_checkpoint_id tới đó trong dữ liệu test. Không UPDATE checkpoint cũ nên không bỏ qua trigger immutable. Checkpoint sequence 1 và 2 vẫn consistent=true.
4. Gửi decideWorkflowRecovery với decision=continue, Idempotency-Key mới và If-Match đúng rowVersion.
5. Quan sát: `{error: "invalid_transition", status: 409, newRuns: 0}`. Không fallback checkpoint sequence 2. Đây là mô phỏng điều kiện lỗi của WF-06.E1, không phải tuyên bố engine tự sinh checkpoint hỏng trong đường chạy bình thường.

**G2 — snapshot đầu ra:**

1. Bước 1 completeRun với refs=[A], A là TypedRef artifact_version có version.
2. Bước 2 completeRun với refs=[B], B khác A.
3. getWorkflow trả số output của các Step là `[1,1,0]` nhưng lastCheckpoint.savedOutputRefs chỉ chứa B. Snapshot được ghi consistent=true.

Probe thực thi hoàn tất exit 0 để ghi nhận quan sát; không tính exit 0 của script probe là hai hành vi mong đợi đã đạt. Hai quan sát trên là cơ sở cho G1/G2.

### AC và phạm vi đã kiểm

| AC/phần yêu cầu | Trạng thái | Mức kiểm | Test/bằng chứng |
| --- | --- | --- | --- |
| PID-00046-AC01, EC01 | Đạt ca nghiệm thu hiện có | PostgreSQL thật, tranh chấp đồng thời | engine.spec.ts › AC01, EC01 — sweeper và kết quả tranh chấp chỉ có một bên thắng; kiểm một trạng thái cuối hợp lệ và chuỗi sự kiện không mâu thuẫn |
| PID-00046-AC02, EC02 | Đạt ca khởi động lại với checkpoint tốt; Recovery còn G1/G2 | PostgreSQL thật + khởi động lại Nest instance | engine.spec.ts › AC02, EC02 — service khởi động lại, phát hiện gián đoạn và giữ checkpoint; bước 1 không giao lại, bước 2 nhận Run mới; hai probe bổ sung như trên |
| EC03 | Đạt | PostgreSQL thật | engine.spec.ts › giữ UUIDv7 cấp trước và kiểm If-Match với phát lại idempotent |
| If-Match/idempotency, DEC-53, agent_not_ready, rollback/outbox | Đạt các ca hiện có | HTTP cục bộ, PostgreSQL/RabbitMQ thật, dispatch stub | Bốn route thiếu header trả 428, lệch trả 412; replay không tạo lệnh thứ hai; prompt Open được giữ khi pause/resume và Cancelled khi hủy; outbox rollback cùng kết quả; service relay phát cả hai loại sự kiện |

2/2 ca nghiệm thu ticket hiện hữu đạt không đồng nghĩa toàn bộ yêu cầu Recovery đã đầy đủ: G1 là nhánh lỗi còn thiếu của CTX-RECOVERY-001, G2 là dữ liệu checkpoint chưa đầy đủ. S01–S03 và O1–O3 có mã/test hiện hữu, nhưng chưa hội tụ hết theo các phát hiện trên. Agent Run/worker thực, bước song song và saga thuộc các PID khác; không yêu cầu triển khai chúng để thay dispatch stub của ticket này.

### Lệnh đã chạy

Môi trường Windows, Node v24.22.3, pnpm 10.34.9; Docker Engine 29.6.1 trong WSL Ubuntu. Integration test dùng `DOCKER_HOST=tcp://127.0.0.1:2375`, `TESTCONTAINERS_HOST_OVERRIDE=127.0.0.1`, giữ phiên WSL trong lúc test. Nx dùng NX_DAEMON=false, NX_ISOLATE_PLUGINS=false và --skip-nx-cache. Không đổi source để vượt kiểm tra.

| Lệnh/kiểm | Kết quả thật |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile` | Exit 0, lockfile khớp; không thay dependencies hoặc lockfile |
| `pnpm.cmd nx run-many -t lint typecheck test build --projects=@sires/orchestration --skip-nx-cache --outputStyle=static` | Exit 0, 34/34 test, 6/6 file; lint/typecheck/build và 4 task phụ thuộc đạt |
| `pnpm.cmd nx run-many -t lint typecheck build --projects=@sires/web --skip-nx-cache --outputStyle=static` | Exit 0, ba target và 3 task phụ thuộc đạt |
| `pnpm.cmd --filter @sires/web exec vitest run src/features/monitoring/workflow.spec.tsx src/features/library/discover.spec.tsx` | Exit 0, 53/53 test trong 2 file đạt; kiểm các bên gọi If-Match bị sửa trong PR |
| Hai probe checkpoint/Recovery trên PostgreSQL cô lập | Chạy được, quan sát tái hiện G1/G2; không phải hai test pass theo kỳ vọng sản phẩm |
| `npx.cmd --yes @redocly/cli@2.11.1 lint openapi.yaml` tại docs/api-design | Exit 0, OpenAPI valid; 3 ngoại lệ lint đã cấu hình được giữ nguyên |
| Redocly bundle openapi.yaml ra file tạm rồi so với dist/openapi.bundled.yaml | Khớp chính xác sau chuẩn hóa CRLF/LF; không ghi đè bundle trong docs |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00046 --result` | KẾT QUẢ ĐỦ, 0 cảnh báo |
| `node scripts/docs/add-license.mjs --check` | 0 file thiếu thông báo giấy phép trong worktree |
| `node scripts/docs/update-index.mjs --check` | Chỉ mục, danh sách PID và taskboard khớp |
| `node scripts/development/check-tracks.mjs --base origin/develop` | contracts-spec, docs, orchestration, repo, web/library, web/monitoring; cảnh báo PR chạm 4 luồng theo rule 1.4.1. Không ghi checker là không có cảnh báo |
| `git diff --check`, trạng thái Git trước khi ghi báo cáo | Sạch whitespace, không thay tracked source/docs/hồ sơ Dev |

Log cục bộ: `.sires/qc-pid46-nx.log`, `.sires/qc-pid46-web.log`, `.sires/qc-pid46-web-tests.log`, `.sires/qc-pid46-recovery-probes.log`, `.sires/qc-pid46-openapi-lint.log`; bundle so sánh `.sires/qc-pid46-openapi.bundled.yaml`, đều ở checkout chính và được Git bỏ qua.

Không chạy lại nx affected toàn monorepo trong vòng QC này; không nhận kết quả hoặc lỗi pytest trong Self-QC làm kết quả tự chạy. Đã đọc GitHub check-runs đúng head 921b3050: build, typescript, contracts, docs và tracks đều completed/success lúc kiểm. CI xanh và 34/34 test không bao phủ hai nhánh checkpoint vừa tái hiện nên không thay kết luận G1/G2.

### Rà phạm vi và giới hạn

- Đã đọc sáu controller operation, WorkflowEngine interface/dispatch stub, engine service, outbox relay, state machine, migration 0003/schema, contract If-Match/ETag và thay đổi các bên gọi web. Không phát hiện import trực tiếp mã/database của service khác trong engine.
- Test migration/DDL trong suite orchestration đạt, gồm subject, hạn mức scholar và backfill discovery cũ 20/0. Quyết định và thay đổi hợp đồng được ghi trong report.md Lần 3 và nhật ký docs_context; QC không tự thay quyết định đó.
- PR chứa thay đổi hợp đồng và hai khu vực web ngoài luồng orchestration để đồng bộ If-Match. Đây là phạm vi thực tế mà checker cảnh báo; PO/code owner cần xem các thay đổi đi cùng, không suy rằng cảnh báo đã được miễn chỉ vì test đạt. Không tạo thêm finding “sửa trái phép” chỉ từ khác biệt với develop khi chưa có đủ căn cứ về các phiên PO đã giao.
- Không có thay đổi bố cục/màn hình được yêu cầu trong PID; phần web được kiểm chức năng request/header và build, chưa kiểm trực quan bằng trình duyệt. Không kết luận nghiệm thu UI, hội tụ worker thật hoặc staging.

### Lệch với Self-QC

QC tự xác nhận 34/34 test orchestration, 53/53 test web và các target còn lại đúng như Self-QC Lần 4. Tuy nhiên Self-QC kết luận đạt từ các ca Recovery với checkpoint hiện tại hợp lệ và kết quả refs rỗng; hai probe có checkpoint inconsistent và hai output TypedRef khác nhau phát hiện G1/G2 chưa được báo. Vì vậy kết luận độc lập là chưa nghiệm thu dù suite hiện hữu đạt.

### Việc còn lại, theo thứ tự phụ thuộc

1. Dev xử lý G1: chọn và dùng checkpoint nhất quán trước đó khi checkpoint mới nhất không dùng được, báo phần mất theo nguồn; thêm test nhánh lỗi này và trường hợp không có checkpoint hợp lệ. Giữ khóa hàng và quyết định Researcher trước khi giao Run mới.
2. Dev xử lý G2: tạo snapshot output refs đầy đủ, có version; thêm test nhiều bước có đầu ra không rỗng và kiểm lại snapshot khi khôi phục.
3. Chạy hồi quy AC01/AC02, Recovery, checkpoint, outbox/rollback và bốn target orchestration; cập nhật Self-QC/report của Dev rồi QC độc lập lần tiếp theo trên commit mới.

### Đề xuất cho PO

Chưa merge/nghiệm thu PR #199 khi G1 HIGH còn mở. Yêu cầu Dev chạy spec-execution-skill PID-00046 để xử lý G1/G2; không sửa hồ sơ để bỏ nhánh lỗi có sẵn trong PRD nếu chưa có quyết định sản phẩm mới. QC không tự sửa code/docs, commit/push, comment hoặc merge PR trong vòng này.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
