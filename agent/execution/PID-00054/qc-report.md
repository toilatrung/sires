# PID-00054 — Báo cáo QC độc lập

**Kết luận mới nhất:** Có thể nghiệm thu PID-00054 — 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW (Lần 2, 09/12/2026, PR #181, commit 6585a4384f35cf7d30dac1c5ff7e5764d38832f0). G6 đã đóng sau khi PR #189 merge và nhánh #181 đồng bộ develop. Kiểm hồi quy Mermaid runc/runsc đạt 16/16; lint, typecheck, test và build đạt. Kết quả LaTeX Lần 1 được duy trì vì source không đổi.

- **Ticket:** [PID-00054](../../../docs/tickets/issues/PID-00054/index.html)
- **Kết quả của Dev:** [report.md](report.md), [implement.md](implement.md), [self-qc.md](self-qc.md) trên nhánh `sandbox-runner/pid-00054-images`.

QC chỉ ghi báo cáo này, không sửa mã hoặc `docs/`. Kết luận áp dụng cho trạng thái mã hiện tại; không kết luận về mã có thể nằm trên nhánh hoặc PR khác.

## Lần 1 — 09/12/2026 · spec-converge-skill — PR #181

Người chạy: congminh1705. PR: https://github.com/toilatrung/sires/pull/181. Nhánh: `sandbox-runner/pid-00054-images`. Rà và chạy runc trên commit `b35cbd17301192f26b6aef227568a972d6365722`, đã xác minh hai lần bằng `git ls-remote origin refs/pull/181/head`. Bổ sung kiểm runsc và Nx trên commit `3e9e10eda6254fd0aad65c4429787a5f89b9f0f0`; commit này chỉ thêm báo cáo QC, không đổi mã triển khai hoặc script test. Các kết quả bổ sung được gộp vào cùng Lần 1 theo yêu cầu của người dùng.

### Khoảng trống

| Mã | Nguồn | Loại | Mức | Bằng chứng (file:dòng, tại commit PR) | Việc cần làm |
| --- | --- | --- | --- | --- | --- |
| G6 | H2/EC14, S05; spec B5; thay đổi H10 trong PR #189 | contradicts | HIGH | `docs/tickets/issues/PID-00054/specs/scope.html:68` và `specs/slices/S05-runsc-evidence.html:37` vẫn yêu cầu bỏ cờ dưới runsc và ghi lỗi; `apps/sandbox-runner/sandbox/mermaid/test.sh:108` lại yêu cầu render thành công, rồi kiểm Namespace và Seccomp-BPF. `agent/execution/PID-00054/self-qc.md:146` cũng yêu cầu chờ PR #189 | PO duyệt/merge cập nhật hồ sơ H10 ở PR #189, rồi Dev cập nhật PR #181 theo develop để mã và hồ sơ cùng phiên bản. Không đổi probe ngược H10 hay dùng cấu hình namespace riêng để ép lỗi. |

G6 là lệch giữa mã và hồ sơ đang đi cùng PR, không phải bằng chứng render hoặc lớp cô lập bị lỗi. Đã đọc H10 tại nhánh `origin/docs/pid-00054-ec14`, commit `77d78e7e1c2f669d9a092fe67b9eaf123b197d8c`, đã xác minh là head PR #189. H10 cho phép probe runsc render thành công và ghi trạng thái sandbox, đồng thời giữ --no-sandbox ở luồng chạy thường. Mã hiện tại phù hợp ý định H10. Tại lúc kiểm, develop remote là `c475651a938547254a4b5aff9385db49c034b72a`; H10 chưa có trong hồ sơ đang kiểm và commit PR #189 chưa là ancestor của develop.

Không phát hiện thêm lỗi mã CRITICAL/HIGH qua rà tĩnh, 46 ca kiểm image và bốn target Nx đã chạy độc lập.

### AC

| AC | Trạng thái | Mức kiểm | Test/bằng chứng | Kết quả |
| --- | --- | --- | --- | --- |
| PID-00054-AC01 | Đạt runc và runsc | Container cục bộ, thao tác tay | latex/test.sh › default-pdflatex | Default ra PDF, main.bbl/main.blg; bibliography đạt |
| PID-00054-AC02 | Đạt runc và runsc | Container cục bộ, thao tác tay | write18-pdflatex, write18-xelatex | Lệnh bị disabled, không tạo SHELL_EXECUTED |
| INT-LATEX-001-AC01 | Đạt runc và runsc | Container cục bộ, thao tác tay | default-xelatex | PDF, main.bbl/main.blg, natbib đạt |
| INT-LATEX-002-AC01 | Đạt runc và runsc | Container cục bộ, thao tác tay | write18 và texmf-hardening | Engine gọi trực tiếp vẫn vô hiệu shell escape; các biến hardening đúng |
| INT-DIAGRAM-002-AC01 | Đạt runc và runsc | Container cục bộ, thao tác tay | mermaid/test.sh › external-image | Lỗi network_blocked, URL có trong log, không để artifact |

Đã xác minh độc lập đủ 5 AC trên cả hai runtime: runc 23/23, runsc 23/23, tổng 46/46 ca đạt. Ticket không có UI nên không áp dụng sires-ui-review. Đây là kiểm image cục bộ, không kiểm staging hoặc tích hợp controller/pool của PID khác.

### Môi trường, dependencies và cách chạy

- Runc chạy trên bản xuất nguyên commit b35cbd1 bằng git archive tại `.sires/qc-pr181`; runsc chạy trực tiếp trong checkout đúng nhánh ở commit 3e9e10ed. Hai bản source có cùng mã triển khai. Các bản QC tạm đã được dọn sau khi ghi nhận kết quả.
- WSL khi kiểm runsc chỉ liệt kê distro `Ubuntu`; gọi `Ubuntu-24.04` trả `WSL_E_DISTRO_NOT_FOUND`. Thực tế kiểm trên Ubuntu 26.04 LTS, kernel `6.6.87.2-microsoft-standard-WSL2`, Docker Engine 29.6.1, có `/dev/kvm`.
- Ban đầu Docker chưa có runsc. Cài bằng script có sẵn, không sửa script: `wsl -d Ubuntu -u root -- env GVISOR_PLATFORM=kvm bash /mnt/d/sires/apps/sandbox-runner/spikes/spk-06/setup-runsc.sh`. Lần đầu khớp SHA-512 nhưng giải nén thất bại do thiếu bzip2; đã cài gói bzip2 rồi chạy lại thành công. Smoke hello-world dưới runsc đạt.
- `runsc version release-20261116.0`, spec 1.2.1. `/etc/docker/daemon.json` đăng ký `/usr/local/bin/runsc` với duy nhất runtimeArgs `--platform=kvm`; không bật `--oci-seccomp`. Không đổi runtime mặc định runc, không đặt giới hạn namespace riêng cho nghiệm thu. Hai test.sh giữ nguyên cờ container, không wrapper Docker.
- Hai image do QC build mới từ source PR để chạy runc, sau đó dùng đúng các image này cho runsc: LaTeX `sha256:7292346185a5c3f943f3265bd994d59b3df9ddaa8329a496e65c40e143993a3e`, Mermaid `sha256:81e155345aac5389d3f7a9a8a1f8ac9b720603812b64cba30ee7038715cb7d6c`. Manifest Debian cả hai image khớp TSV bằng chứng khi đối chiếu bằng Compare-Object. Log runsc đầy đủ lưu cục bộ tại `.sires/qc-runsc-latex.log` và `.sires/qc-runsc-mermaid.log` (Git bỏ qua).
- Nx chạy trên Windows, Node v24.22.3, pnpm 10.34.9 đúng packageManager của repo. `pnpm.cmd install --frozen-lockfile` cài đủ 18 workspace project, lockfile khớp và bỏ qua resolution. Lần cài ban đầu mắc ở node_modules cũ; đã dừng tiến trình và cài trên bản xuất sạch nguyên commit 3e9e10ed tại `.sires/qc-nx-pr181`. Lượt sandbox gặp EACCES mạng; chạy lại có quyền mạng thành công, exit 0. Dependencies trong checkout chính cũng được cài hoàn tất.
- Không đổi package.json, pnpm-workspace.yaml hoặc pnpm-lock.yaml; không mở thêm quyền cho script package bị pnpm bỏ qua. Nx không dùng cache. Các postinstall được cấu hình cho phép đã chạy. Bản source QC tạm cho Nx đã được dọn.

### Lệnh đã chạy

| Lệnh/kiểm | Kết quả độc lập |
| --- | --- |
| `git ls-remote origin refs/pull/181/head refs/pull/189/head refs/heads/develop` | Xác minh các commit nêu trên; head #181 không đổi khi kiểm lại trước commit báo cáo |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00054 --result` | KẾT QUẢ ĐỦ, 0 cảnh báo |
| `node scripts/docs/add-license.mjs --check` | 0 file thiếu thông báo giấy phép trên bản source PR |
| `node scripts/docs/update-index.mjs --check` | Chỉ mục, taskboard khớp |
| `node --check` cho parse.mjs và render.mjs | Đạt |
| `bash -n` cho hai test.sh qua WSL | Đạt |
| `bash apps/sandbox-runner/sandbox/latex/test.sh --runtime runc` | Build image mới từ Dockerfile PR; 15/15 ca đạt, 0 failing cases, exit 0 |
| `bash apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runc` | Build image mới từ Dockerfile PR; 8/8 ca đạt, 0 failing cases, exit 0; gồm đối chứng Chromium No usable sandbox |
| `wsl -d Ubuntu -- bash /mnt/d/sires/apps/sandbox-runner/sandbox/latex/test.sh --runtime runsc` | 15/15 ca đạt, 0 failing cases, exit 0 |
| `wsl -d Ubuntu -- bash /mnt/d/sires/apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runsc` | 8/8 ca đạt, 0 failing cases, exit 0 |
| Đọc `/opt/sires/packages.tsv` bằng docker run không mạng/rootfs chỉ đọc/UID 65532; Compare-Object với evidence/sires-sandbox-*-packages.tsv | Manifest Debian cả hai image khớp, không có dòng lệch |
| `pnpm.cmd install --frozen-lockfile` | Đạt, exit 0; không sửa lockfile |
| `pnpm.cmd nx run-many -t lint typecheck test build --projects=@sires/sandbox-runner --skip-nx-cache --outputStyle=static` | Đạt, exit 0, cả bốn target và bốn task phụ thuộc; chi tiết bên dưới |
| check-tracks | Không dùng diff nhánh contracts để kết luận ranh giới PR #181; rà Output trực tiếp trên mã PR, không kết luận lịch sử thay đổi ngoài phạm vi từ checkout sai |

LaTeX: default-pdflatex, default-xelatex, missing-package, readonly-nonroot, unsupported-compiler, write18-pdflatex, write18-xelatex, latexmkrc, input-outside, network, texmf-hardening, memory, thesis-xelatex-vi, journal-class, loop đều đạt trên cả hai runtime. Ca loop có diagnostic `timeout: sending signal KILL to command 'bash'`, PASS exit 124 như yêu cầu deadline 120 giây.

Mermaid đạt các ca chung flowchart, readonly-nonroot, external-image, external-link, invalid-syntax, html-label, pdf-fallback-png. Ca chromium-sandbox-control đạt trên runc. Ca chromium-sandbox-probe đạt trên runsc: bỏ cờ vẫn xuất PDF, Chromium `156.0.8078.79` báo `Layer 1 Sandbox: Namespace`, `PID namespaces: Yes`, `Network namespaces: Yes`, `Seccomp-BPF sandbox: Yes`. Kết quả phù hợp H10 của PR #189, không phù hợp giả định cũ đòi Chromium lỗi dưới runsc.

#### Chi tiết bốn target Nx

```powershell
$env:NX_DAEMON='false'
$env:NX_ISOLATE_PLUGINS='false'
pnpm.cmd nx run-many -t lint typecheck test build --projects=@sires/sandbox-runner --skip-nx-cache --outputStyle=static
```

| Target | Kết quả |
| --- | --- |
| @sires/sandbox-runner:lint | Đạt — eslint ., không lỗi |
| @sires/sandbox-runner:typecheck | Đạt — tsc -p tsconfig.json --noEmit |
| @sires/sandbox-runner:test | Đạt — Vitest 4.1.12, 1 test file, 1 test passed |
| @sires/sandbox-runner:build | Đạt — tsc -p tsconfig.build.json |

Nx báo `Successfully ran targets lint, typecheck, test, build for project @sires/sandbox-runner and 4 tasks it depends on`. Bốn task phụ thuộc gồm contracts:generate-ts (9 internal APIs, 42 messages), contracts:build, testing:build và platform:build, đều đạt. Chỉ có cảnh báo môi trường FORCE_COLOR/NO_COLOR, không có target lỗi. Đây là các target của sandbox-runner cùng task phụ thuộc, không phải toàn bộ test của mọi service trong monorepo.

### Lệch với Self-QC

Dev ghi 46/46 ca trên runc và runsc. QC đã đọc log `evidence/qc1-*` của Dev và tự chạy lại đủ 46/46 ca, kết quả khớp Self-QC lần 6/7 của Dev ở phần runtime. Log Dev gắn commit `2509100e8dae248e2c609d4b97039ab6b01c881e`; QC kiểm mã b35cbd1 và 3e9e10ed, trong đó fixture đọc trạng thái Chromium đã sửa globalThis.document. Bốn target Nx cũng đã được xác minh độc lập, không chỉ dựa vào lời khai của Dev.

### Việc còn lại, theo thứ tự phụ thuộc

1. PO xử lý PR #189/H10; Dev đồng bộ PR #181 theo develop và ghi commit mới (G6).
2. Sau khi đồng bộ, QC đối chiếu phần thay đổi và kiểm lại các kiểm tra bị ảnh hưởng trước khi kết luận có thể merge/nghiệm thu.

### Đề xuất cho PO

Chưa chốt nghiệm thu PR #181 khi G6 còn mở. Kiểm độc lập runtime và bốn target service đã hoàn tất, không yêu cầu viết lại hai image. Đề xuất luồng infra ghi nhận bzip2 là prerequisite của script cài runsc khi bảo trì môi trường. QC chỉ sửa báo cáo này, không sửa code, docs, hồ sơ Dev hoặc taskboard.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).

## Lần 2 — 09/12/2026 · spec-converge-skill — cập nhật develop và PR #181

Người chạy: congminh1705. Nhánh `sandbox-runner/pid-00054-images`, commit `6585a4384f35cf7d30dac1c5ff7e5764d38832f0`. GitHub API xác nhận đây là head PR #181. `origin/develop` ở `de4c87f7`, là ancestor của head PR. PR #189 đã merged; hồ sơ H10 hiện có trong checkout của PR #181.

QC trên Git worktree `D:/sires/.sires/worktrees/pid-00054`, gắn đúng nhánh PID-00054. Checkout chính vẫn ở nhánh manuscript, có báo cáo PID-00053 chưa commit; không di chuyển, sửa hoặc đưa báo cáo đó vào nhánh PID-00054.

### Khoảng trống và kết quả xử lý lần trước

**Đã hội tụ trong phạm vi PID-00054.** Không còn khoảng trống CRITICAL/HIGH/MEDIUM/LOW được xác định qua lần kiểm này.

| Mã | Mức trước | Trạng thái | Bằng chứng hiện tại |
| --- | --- | --- | --- |
| G6 | HIGH | Đã đóng | PR #189 đã merge vào develop và nhánh #181 đã đồng bộ. `docs/tickets/issues/PID-00054/index.html:122` ghi H10; `specs/scope.html:68` yêu cầu runsc bỏ cờ vẫn render và ghi trạng thái sandbox, runc bỏ cờ ghi lỗi. `specs/slices/S05-runsc-evidence.html:37` và `:41` yêu cầu lệnh chuẩn, không cấu hình container riêng. Acceptance, S04, spec B5 và designs/notes cũng đã đồng bộ. Test hiện tại phù hợp tiêu chí mới và đã chạy lại đạt. |

G6 được đóng nhờ thay đổi hồ sơ được PO chốt và đã merge, không phải do đổi test để tạo lỗi nhân tạo. Giữ --no-sandbox ở đường chạy thường theo H2/H10; quyết định bỏ cờ trên node pool thuộc AQ-14/PID-00112, ngoài phạm vi image của PID này.

### Phạm vi hồi quy và AC

So b74bd245 (báo cáo Lần 1 đã push) với head mới: trong phạm vi PID-00054 chỉ có bảy file hồ sơ cập nhật H10; không đổi apps/sandbox-runner hoặc các thư viện TS platform/contracts/testing. Hai lệnh `git rev-parse b74bd245:apps/sandbox-runner HEAD:apps/sandbox-runner` cùng trả tree `e467982a541d52c135c7aa97f81d89849d5e9239`, bao gồm source, Dockerfile, fixture và test. Vì vậy chạy lại Mermaid cho tiêu chí EC14/H10 được thay đổi và bốn target Nx theo lockfile hiện tại; không chạy lặp hai suite LaTeX có source và tiêu chí giữ nguyên.

| AC | Trạng thái | Bằng chứng và mức kiểm |
| --- | --- | --- |
| PID-00054-AC01 | Đạt, duy trì từ Lần 1 | Default pdfLaTeX dưới runc/runsc ở Lần 1; tree source LaTeX không đổi, không chạy lại trong Lần 2 |
| PID-00054-AC02 | Đạt, duy trì từ Lần 1 | write18 trên hai engine dưới runc/runsc đã đạt; source/fixture/texmf.cnf không đổi |
| INT-LATEX-001-AC01 | Đạt, duy trì từ Lần 1 | XeLaTeX/BibTeX/natbib đã đạt trên cả hai runtime; không đổi source/tiêu chí |
| INT-LATEX-002-AC01 | Đạt, duy trì từ Lần 1 | write18 và texmf-hardening đã đạt trên cả hai runtime; không đổi source/tiêu chí |
| INT-DIAGRAM-002-AC01 | Đạt, kiểm lại Lần 2 | external-image bị chặn, ghi URL, không để artifact; suite Mermaid chạy trực tiếp từ worktree head mới trên cả runc/runsc |

EC14/H10 kiểm lại: runc `chromium-sandbox-control` đạt (bỏ cờ thì lỗi No usable sandbox, không artifact). Runsc/KVM `chromium-sandbox-probe` đạt (bỏ cờ vẫn tạo PDF, Chromium báo Layer 1 Sandbox = Namespace, PID/Network namespaces = Yes, Seccomp-BPF sandbox = Yes). Không wrapper Docker, không chỉnh namespace hoặc cờ container riêng cho nghiệm thu.

Lần này chạy mới 16 ca Mermaid (8 runc + 8 runsc), không ghi là đã chạy mới 46 ca. Bằng chứng tổng 46/46 của Lần 1 vẫn áp dụng cho source image không đổi; kết quả hồi quy xác nhận tiêu chí Mermaid theo H10 và các target service trên head mới. Không kiểm controller, pool, node pool hoặc staging của PID khác; ticket không có UI.

### Lệnh đã chạy

Môi trường: Windows Node v24.22.3/pnpm 10.34.9; Docker trong WSL Ubuntu; runsc release-20261116.0, spec 1.2.1, runtimeArgs duy nhất --platform=kvm, không bật --oci-seccomp. Image Mermaid vẫn là `sha256:81e155345aac5389d3f7a9a8a1f8ac9b720603812b64cba30ee7038715cb7d6c`, đúng image đã build và kiểm manifest ở Lần 1.

| Lệnh/kiểm | Kết quả thật |
| --- | --- |
| GitHub API pulls/181 và pulls/189; git fetch origin develop sandbox-runner/pid-00054-images | PR #181 open, head 6585a438; PR #189 merged; đã lấy cập nhật trước khi kiểm |
| `git merge-base --is-ancestor origin/develop HEAD` | Exit 0: nhánh PR chứa develop de4c87f7 |
| `git diff b74bd245 HEAD -- apps/sandbox-runner libs/ts/platform libs/ts/contracts libs/ts/testing` | Rỗng; không thay mã trong phạm vi này |
| `pnpm.cmd install --frozen-lockfile` trong worktree | Exit 0, lockfile khớp; không sửa manifest/lockfile |
| `wsl -d Ubuntu -- bash /mnt/d/sires/.sires/worktrees/pid-00054/apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runc` | Exit 0, 8 PASS, 0 failing cases |
| `wsl -d Ubuntu -- bash /mnt/d/sires/.sires/worktrees/pid-00054/apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runsc` | Exit 0, 8 PASS, 0 failing cases; probe Chromium 156.0.8078.79 báo Namespace và Seccomp-BPF như H10 |
| `pnpm.cmd nx run-many -t lint typecheck test build --projects=@sires/sandbox-runner --skip-nx-cache --outputStyle=static` | Exit 0; cả bốn target và bốn task phụ thuộc đạt, không dùng cache. Vitest 4.1.12: 1 test file, 1 test passed. NX_DAEMON=false và NX_ISOLATE_PLUGINS=false |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00054 --result` | KẾT QUẢ ĐỦ, 0 cảnh báo |
| `node scripts/docs/add-license.mjs --check` trong worktree | 0 file thiếu thông báo giấy phép |
| `node scripts/docs/update-index.mjs --check` trong worktree | Chỉ mục và taskboard khớp |
| `node scripts/development/check-tracks.mjs --base origin/develop` | tracks touched: repo, sandbox-runner |
| GitHub check-runs đúng head 6585a438, đọc khi hoàn tất QC | build, typescript, docs và tracks đều completed/success. Head PR #181 vẫn là 6585a438; đây là kết quả CI, tách biệt các lệnh tự chạy cục bộ |

Log đầy đủ lưu cục bộ: `.sires/qc2-pid54-mermaid-runc.log`, `.sires/qc2-pid54-mermaid-runsc.log`, `.sires/qc2-pid54-nx.log` ở checkout chính. Đây là log QC, không ghi đè evidence hoặc Self-QC của Dev. Không chạy lại nx affected toàn monorepo vì source và thư viện liên quan không đổi; không coi kết quả các project khác là đã tự chạy trong lượt này.

### Lệch với Self-QC

Self-QC trước đây ghi phải chờ PR #189 merge để đối chiếu H10. Điều kiện đó nay đã hoàn tất và QC đã xác nhận trực tiếp trên head #181 có develop mới. Kết quả hồi quy Mermaid và Nx khớp kết luận Dev; không phát hiện lệch mới. Giữ lịch sử G6 ở Lần 1; trạng thái mới nhất của G6 là đã đóng theo bảng trên.

### Việc còn lại và đề xuất cho PO

Không còn việc khắc phục bắt buộc trong phạm vi PID-00054 được tìm thấy ở Lần 2. PO có thể xem xét merge/nghiệm thu ticket theo H10 và phạm vi image đã chốt. Công việc controller/pool, node pool và CI/registry của PID khác không chuyển thành điều kiện mới cho ticket này. QC chỉ cập nhật qc-report.md, không sửa code/docs/hồ sơ Dev và không tự merge, commit/push hoặc đăng comment PR.
