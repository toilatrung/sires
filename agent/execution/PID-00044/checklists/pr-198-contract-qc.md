# PID-00044 — QC hợp đồng PR #198

**Kết luận:** Đạt kiểm tra hợp đồng cục bộ — 0 CRITICAL, 0 HIGH, 0 MEDIUM; còn **1 LOW** đồng bộ mô tả (10/12/2026).

Người chạy: **congminh1705**. PR [#198](https://github.com/toilatrung/sires/pull/198), nhánh `contracts/workflow-created-workspace`, commit **`dd736b098454dd59a905f1e190601851e5d14c75`**, base `develop`. Worktree `D:/sires/.sires/worktrees/pr-198`.

Đây là QC riêng PR hợp đồng/hồ sơ, không phải chạy lại QC mã Workspace trên PR #187. Báo cáo để trong thư mục checklist của PID để không tạo hai bản `qc-report.md` cạnh tranh khi các nhánh cùng PID merge. Không sửa hợp đồng, hồ sơ nguồn hay mã service trong phiên này.

## Checklist và kết quả

- [x] `workflow.created` có `workspace` trong `x-consumers`, giữ `planning`.
- [x] `operations.workspaceConsumes.messages` tham chiếu message `workflowCreated`; producer/operation gửi hiện có được giữ.
- [x] Payload thêm `required: [projectId]` vào đúng nhánh allOf của envelope, không chỉ thay mô tả.
- [x] Probe validator của repo: payload đủ trường và UUID hợp lệ qua; thiếu projectId, projectId null hoặc UUID sai đều bị từ chối.
- [x] Description nêu Workspace ghi Created vào replica, chặn archive/delete; không giả định producer phát status_changed cho trạng thái đầu.
- [x] Spec 2.3, O12, 4.3, EC19/EC24 và phần consumer/test của S07 đã nêu sự kiện tạo và fallback thiếu projectId.
- [x] Fallback mô tả phân biệt đúng hai sự kiện: status_changed thiếu projectId bị bỏ qua/ack; created thiếu projectId ghi project chưa biết và chặn cùng tài khoản đến khi có project thật. Tương ứng mã đã QC ở PR #187, không đổi fallback thành chấp nhận payload thiếu trường theo schema.
- [x] README API ghi thay đổi không tương thích ngược; docs_context có nhật ký. Không thay đổi DDL/runtime trong PR này; DDL/replica ở PR #187 theo mô tả phạm vi.
- [ ] Mọi bản tóm tắt hồ sơ đều đã phản ánh đủ hai sự kiện — còn G1 bên dưới.

## Khoảng trống

| Mã | Loại | Mức | Bằng chứng | Việc cần làm |
| --- | --- | --- | --- | --- |
| G1 | partial | LOW | `docs/tickets/issues/PID-00044/specs/brief.html:67` vẫn định nghĩa bản sao dựng từ workflow.status_changed; `specs/scope.html:36` P8 cũng chỉ nêu sự kiện đó. S07 phần mở đầu (`:26`), bước DDL (`:35`, `:37`) vẫn dùng câu cũ, trong khi phần consumer mới đã nghe thêm workflow.created. | Đồng bộ các đoạn tóm tắt/thiết kế này khi cập nhật hồ sơ. Đây là thiếu nhất quán câu chữ; schema và phần quy tắc chi tiết mới đã đúng. |

Không tìm thấy lỗi schema hoặc thiếu khai báo Workspace trong operation. Không đổi kết luận G2/G3 của QC PR #187 về If-Match/APR và IdempotencyModule: các điểm đó ngoài phạm vi PR #198 và không được PR này giải quyết.

## Lệnh đã tự chạy

Môi trường Windows, Node v24.22.3, pnpm 10.34.9, uv/Python cho validator và drift. PR chỉ đổi tài liệu/hợp đồng, không cần Docker để kiểm các thay đổi này.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile` | Thoát 0; lockfile không đổi. |
| `npx.cmd --yes @redocly/cli@2.11.1 lint events/asyncapi.yaml` tại docs/api-design | Thoát 0; API description valid. Thông báo phiên bản mới và định dạng stderr PowerShell không phải lỗi lint. |
| `pnpm.cmd nx run-many -t lint typecheck test build check-drift --projects=@sires/contracts --skip-nx-cache --outputStyle=static` | Thoát 0; cả năm target đạt, generate-ts phụ thuộc đạt. **14/14 test**, 0 fail/skip. Check-drift sinh TS/Python, kiểm agent-core/knowledge/sires-common: đạt. |
| Probe Python qua `infra/ci/asyncapi_payload.py::message_errors` | **4/4 ca đạt**: payload hợp lệ không lỗi; thiếu projectId báo required; null báo không phải string; `x` báo không phải UUID. Đồng thời assert Workspace có ở x-consumers và operation, planning vẫn có. Probe chỉ chạy trong bộ nhớ, không thêm test/source. |
| `node agent/skills/po/scaffold-docs-skill/scripts/check-docs.mjs docs/tickets --skip docs/ui-design/pages --skip docs/api-design/dist` | **1167 file, 0 lỗi**. |
| `node scripts/docs/update-index.mjs --check` | Đạt, chỉ mục/taskboard khớp 164 PID. |
| `node scripts/docs/add-license.mjs --check` | Lượt trước khi drift xong: 0 file thiếu. Lượt cuối sau drift: 3 `.mypy_cache/.gitignore` ở agent-core, knowledge, sires-common thiếu header; đều là cache ignored do mypy sinh. Không ghi license scan toàn workspace cuối phiên là sạch. Checklist có header, không có thay đổi tracked ngoài checklist. |
| `node scripts/development/check-tracks.mjs --base origin/develop` | Thoát 0; contracts-spec, docs. |
| `git diff --check` | Đạt; không có thay đổi tracked do generate/check-drift. |

Log ngoài Git ở checkout chính: `.sires/qc-pr198-install.log`, `.sires/qc-pr198-lint.log`, `.sires/qc-pr198-contracts.log`.

CI trên đúng head dd736b09: **build, typescript, contracts, asyncapi-payload, tracks, docs đều success**. [Contracts](https://github.com/toilatrung/sires/actions/runs/48469403093/job/148889654169), [AsyncAPI payload](https://github.com/toilatrung/sires/actions/runs/48469403093/job/148889654309), [build](https://github.com/toilatrung/sires/actions/runs/48469403093/job/148891504095). Không chạy lại toàn bộ Nx affected hoặc test runtime Workspace/Orchestration trong phiên này.

## Tương thích và giới hạn kết luận

- `projectId` từ tùy chọn thành bắt buộc là **breaking change**, dù data của message không đổi. Payload cũ không projectId bị validator mới từ chối, đã được probe xác minh. Phải đồng bộ producer trước khi dùng contract này để chặn payload trong môi trường thật; không coi schemaVersion 1 tự tạo ra khả năng tương thích với payload cũ.
- Kiến trúc 3.6.6 yêu cầu phiên bản mới/giữ bản cũ khi đổi phá vỡ hợp đồng đang được dùng. PR ghi PO đã chốt bổ sung trường trước triển khai producer; khi merge, PO cần xác nhận giả định chưa có producer/payload cũ cần duy trì. Nếu đã có triển khai dùng payload cũ, áp dụng quy tắc versioning/rollout của kiến trúc thay vì chỉ thay schema tại chỗ. QC không tự tạo ngoại lệ kiến trúc hoặc xác nhận trạng thái deployment không có bằng chứng.
- Đối chiếu đọc bổ sung nhánh PR #199 tại worktree pid-00046: `workflow-engine.service.ts:188` đặt `projectId: input.projectId` khi phát workflow.created. Đó là bằng chứng mã producer đang review, **không phải** bằng chứng producer đã merge/deploy hay kiểm end-to-end với PR #198.
- Type message của generator hiện chiếu phần data; việc không thấy thay đổi type sinh không chứng minh envelope projectId đã được TypeScript bắt buộc cho mỗi message. Phiên này dùng validator schema để xác minh ràng buộc; generate/typecheck/drift đều đạt. Không tuyên bố đã so sánh byte mọi output với baseline develop.
- PR #198 không chứa mã replica/DDL từ PR #187. Schema và tài liệu đúng không chứng minh runtime đã subscribe, đã chặn archive/delete, Secret hợp lệ hoặc đã hội tụ liên service. Các bằng chứng runtime của PR #187 được lưu ở báo cáo riêng.

## Việc còn lại và đề xuất

1. Đồng bộ các đoạn mô tả cũ (G1).
2. PO xác nhận điều kiện rollout của breaking change và thứ tự đồng bộ PR #198 với producer/consumer trước triển khai.
3. Sau merge, nhánh PR #187/#199 cần nhận hợp đồng mới và chạy lại kiểm tra phần thay đổi liên quan; không đổi báo cáo QC trước thành “đã kiểm kết hợp ba PR”.

Về schema và nội dung chính, **có thể xem xét merge PR #198**, còn 1 LOW câu chữ. Điều kiện triển khai/versioning nêu trên cần được xác nhận riêng; không sửa nguồn trong phiên QC này.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../../LICENSES.md).
