# PID-00054 — Báo cáo QC độc lập

**Kết luận mới nhất:** Còn việc — 0 CRITICAL, 1 HIGH (Lần 2, 09/12/2026, PR #181, commit b35cbd17301192f26b6aef227568a972d6365722). Chưa chốt nghiệm thu: cần đồng bộ hồ sơ H10 và hoàn tất kiểm độc lập runsc. Kết luận Lần 1 bị rút lại do kiểm nhầm checkout, không áp dụng cho PR #181.

- **Ticket:** [PID-00054](../../../docs/tickets/issues/PID-00054/index.html)
- **Kết quả của Dev:** [report.md](report.md), [implement.md](implement.md), [self-qc.md](self-qc.md) trên nhánh `sandbox-runner/pid-00054-images`.

QC chỉ ghi báo cáo này, không sửa mã hoặc `docs/`. Kết luận áp dụng cho trạng thái mã hiện tại; không kết luận về mã có thể nằm trên nhánh hoặc PR khác.

## Lần 1 — 09/12/2026 · spec-converge-skill — RÚT LẠI: kiểm nhầm checkout

Người chạy: Codex, theo yêu cầu QC độc lập của người dùng. Mã nguồn: nhánh `contracts/pid-00163-code-point`, commit `163a371b1d6d4a210e9a86fa104bc3f30ade810b`; working tree sạch trước QC.

### Khoảng trống

Toàn bộ phần triển khai PID-00054 còn thiếu trên checkout này. Liệt kê dưới đây theo nhóm đầu ra, không tính lặp từng AC thành lỗi riêng. `Get-ChildItem -Force apps/sandbox-runner/sandbox -Recurse` xác nhận chỉ có hai thư mục `latex`, `mermaid`, mỗi thư mục chỉ có `README.md`; kể cả file ẩn bắt buộc cũng chưa có. Mã spike không thay thế đầu ra O1–O5.

| Mã | Nguồn (AC, O, B, nguyên tắc) | Loại | Mức | Bằng chứng (file:dòng) | Việc cần làm |
| --- | --- | --- | --- | --- | --- |
| G1 | O1; B1, B2, B4; S01–S03; PID-00054-AC01, AC02; INT-LATEX-001-AC01, INT-LATEX-002-AC01 | missing | CRITICAL | `apps/sandbox-runner/sandbox/latex/README.md:3` còn ghi Dockerfile viết sau spike; toàn thư mục không có Dockerfile, packages.txt, texmf.cnf, lệnh vào, fixtures, test.sh, .dockerignore | Triển khai image TeX Live 2022 ghim digest/snapshot, manifest và phiên bản; pdfLaTeX/XeLaTeX + BibTeX/natbib; cô lập, hardening và các ca kiểm theo S01–S03, EC tương ứng. Chưa có mã để xác minh shell escape bị tắt; đây là thiếu triển khai, không phải phát hiện khai thác thành công. |
| G2 | O2; B3, B4; S04; INT-DIAGRAM-002-AC01 | missing | CRITICAL | `apps/sandbox-runner/sandbox/mermaid/README.md:3` còn ghi Dockerfile viết sau spike; toàn thư mục không có Dockerfile, package.json, package-lock.json, lệnh parse/render, fixtures, test.sh, .dockerignore | Triển khai image Mermaid/Chromium ghim phiên bản, chặn request, strict config, SVG/PDF và PNG fallback, cùng bộ kiểm S04. |
| G3 | O3; B4; EC19 | missing | HIGH | Không tồn tại `apps/sandbox-runner/sandbox/.gitattributes` qua kiểm kê có `-Force`; spec mục 3, O3 yêu cầu file này | Tạo quy tắc LF và binary đúng O3; kiểm checkout Windows và chạy script trong WSL. |
| G4 | O5; B5; H1, H2, H3; S05; EC14, EC20, EC23 | missing | HIGH | Trước QC không tồn tại cả `agent/execution/PID-00054/`; không có `evidence/` | Sau G1/G2, chạy đủ runc/runsc cho cả hai image; lưu runtime/config thật, manifest so build lại, kích thước image, ca bỏ --no-sandbox dưới runsc và kết quả từng ca. |
| G5 | O4, phần README của O1/O2; B5; hồ sơ kết quả bước 2 của spec-converge | missing | HIGH | `apps/sandbox-runner/README.md:22` chỉ nói image chốt sau spike; hai README image chỉ có mô tả khung; `check-pid.mjs PID-00054 --result` báo chưa có thư mục kết quả Dev | Viết hướng dẫn build/chạy/kiểm, giao diện lệnh, giới hạn và ranh giới PID; Dev hoàn tất report.md, implement.md, self-qc.md, tự converge và mở PR trước vòng QC nghiệm thu. |

### AC

| AC | Trạng thái | Mức kiểm | Test | Kết quả lệnh |
| --- | --- | --- | --- | --- |
| PID-00054-AC01 | Chưa — missing | Rà tĩnh; chưa kiểm container | latex/test.sh › default-pdflatex | Không chạy — test.sh và Dockerfile chưa có |
| PID-00054-AC02 | Chưa — missing | Rà tĩnh; chưa kiểm container | latex/test.sh › write18 | Không chạy — test.sh và lệnh vào chưa có |
| INT-LATEX-001-AC01 | Chưa — missing | Rà tĩnh; chưa kiểm container | latex/test.sh › default-xelatex | Không chạy — test.sh và image definition chưa có |
| INT-LATEX-002-AC01 | Chưa — missing | Rà tĩnh; chưa kiểm container | latex/test.sh › write18, texmf-hardening | Không chạy — test.sh và texmf.cnf chưa có |
| INT-DIAGRAM-002-AC01 | Chưa — missing | Rà tĩnh; chưa kiểm container | mermaid/test.sh › external-image | Không chạy — test.sh và lệnh render chưa có |

Độ phủ triển khai được xác minh: 0/5 AC đạt; 0/5 slice hoàn tất. Ticket không có UI nên không áp dụng sires-ui-review. H1 yêu cầu kiểm riêng runc và runsc trong WSL; không dùng test Nx hoặc kết quả spike để thay thế.

### Lệnh đã chạy

| Lệnh | Kết quả |
| --- | --- |
| `git status --short` | Sạch trước khi tạo báo cáo |
| `git branch --show-current`; `git rev-parse HEAD` | Nhánh và commit như đầu báo cáo |
| `rg --files docs/tickets/issues/PID-00054 agent/execution/PID-00054` | Có hồ sơ ticket/spec; thư mục kết quả Dev không tồn tại trước QC |
| `rg --files apps/sandbox-runner/sandbox`; `Get-ChildItem -Force apps/sandbox-runner/sandbox -Recurse` | Chỉ hai README; không có file triển khai hay script kiểm |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00054 --result` | KẾT QUẢ CHƯA ĐỦ: 1 lỗi, 0 cảnh báo — chưa có agent/execution/PID-00054. Chạy trước khi tạo báo cáo này |
| `node scripts/development/check-tracks.mjs --base origin/develop` | In `tracks touched: contracts`; đây là kết quả nhánh checkout hiện tại, không chứng minh ranh giới PR PID-00054 |
| `node scripts/docs/add-license.mjs --check` | Không hoàn tất — EPERM khi scandir `D:\sires\.pytest_cache`; không ghi đạt |
| `bash apps/sandbox-runner/sandbox/latex/test.sh --runtime runc` và `--runtime runsc` | Không chạy — script không tồn tại |
| `bash apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runc` và `--runtime runsc` | Không chạy — script không tồn tại |
| `pnpm nx affected -t lint typecheck test build` | Không chạy — chưa có mã triển khai PID-00054 trong checkout; affected trên nhánh contracts không kiểm được hai image. Theo H1, bộ kiểm image không thuộc nx test |

### Lệch với Self-QC

Không thể đối chiếu: chưa có self-qc.md, report.md hoặc implement.md của PID-00054 trên checkout. Không suy đoán Dev đã báo xong, đã mở PR hay đã triển khai ở nhánh khác.

### Việc còn lại, theo thứ tự phụ thuộc

1. Dev triển khai S01 và S04 đúng O1/O2, tiếp tục hardening S02 và package/font S03 (G1, G2; toàn bộ 5 AC).
2. Bổ sung .gitattributes trước khi kiểm checkout Windows/WSL (G3, O3, EC19).
3. Chạy đủ bộ kiểm runc/runsc, bổ sung bằng chứng S05 và kiểm tái lập manifest/kích thước (G4, O5; toàn bộ 5 AC).
4. Hoàn thiện README và hồ sơ Dev; tự converge không còn CRITICAL/HIGH, mở PR; chạy lại QC độc lập trên mã triển khai thực tế (G5, O4; G1–G4).

### Đề xuất cho PO

Chưa merge hoặc nghiệm thu PID-00054 dựa trên checkout này. Nếu có nhánh/PR triển khai riêng, vòng QC kế tiếp cần kiểm đúng checkout đó; báo cáo này không đánh giá mã chưa hiện diện. Không yêu cầu sửa spec hoặc thêm CI, controller, pool, node pool: các phần này ngoài phạm vi PID-00054. Không commit/push hoặc đổi taskboard trong vòng QC này.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).

## Lần 2 — 09/12/2026 · spec-converge-skill — PR #181

Người chạy: Codex. PR: https://github.com/toilatrung/sires/pull/181. Nhánh: `sandbox-runner/pid-00054-images`. Commit: `b35cbd17301192f26b6aef227568a972d6365722`. Đã xác minh hai lần bằng `git ls-remote origin refs/pull/181/head`. Rà và chạy mã từ bản xuất nguyên commit bằng git archive tại `.sires/qc-pr181`, không đổi nhánh làm việc của người dùng.

**Đính chính:** Lần 1 kiểm nhầm nhánh contracts. Toàn bộ G1–G5 và kết luận 2 CRITICAL/3 HIGH của Lần 1 bị rút lại đối với PR #181. PR có Dockerfile, lệnh vào, cấu hình, fixture, hai bộ kiểm, .gitattributes, README và hồ sơ Dev. Không dùng kết luận Lần 1 để chặn PR.

### Khoảng trống

| Mã | Nguồn | Loại | Mức | Bằng chứng (file:dòng, tại commit PR) | Việc cần làm |
| --- | --- | --- | --- | --- | --- |
| G6 | H2/EC14, S05; spec B5; thay đổi H10 trong PR #189 | contradicts | HIGH | `docs/tickets/issues/PID-00054/specs/scope.html:68` và `specs/slices/S05-runsc-evidence.html:37` vẫn yêu cầu bỏ cờ dưới runsc và ghi lỗi; `apps/sandbox-runner/sandbox/mermaid/test.sh:108` lại yêu cầu render thành công, rồi kiểm Namespace và Seccomp-BPF. `agent/execution/PID-00054/self-qc.md:146` cũng yêu cầu chờ PR #189 | PO duyệt/merge cập nhật hồ sơ H10 ở PR #189, rồi Dev cập nhật PR #181 theo develop để mã và hồ sơ cùng phiên bản. Không đổi probe ngược H10 hay dùng cấu hình namespace riêng để ép lỗi. |

G6 là lệch giữa mã và hồ sơ đang đi cùng PR, không phải bằng chứng render hoặc lớp cô lập bị lỗi. Đã đọc H10 tại nhánh `origin/docs/pid-00054-ec14`, commit `77d78e7e1c2f669d9a092fe67b9eaf123b197d8c`; xác minh đây là head PR #189. H10 cho phép probe runsc render thành công và ghi trạng thái sandbox, đồng thời giữ --no-sandbox ở luồng chạy thường. Mã hiện tại phù hợp ý định H10 này. Tại lúc kiểm, develop remote là `c475651a938547254a4b5aff9385db49c034b72a`; H10 chưa có trong hồ sơ đang kiểm, và commit PR #189 chưa là ancestor của develop.

Không phát hiện thêm CRITICAL/HIGH về triển khai qua rà tĩnh và các ca runc đã chạy. Kết luận này có giới hạn: chưa tự chạy được runsc trên máy QC, không suy kết quả từ Self-QC.

### AC

| AC | Trạng thái | Mức kiểm | Test/bằng chứng | Kết quả |
| --- | --- | --- | --- | --- |
| PID-00054-AC01 | Đạt runc; runsc chưa tự xác minh | Container runc, thao tác tay | latex/test.sh › default-pdflatex | Build Default ra PDF, bibliography; kiểm chạy thực tế |
| PID-00054-AC02 | Đạt runc; runsc chưa tự xác minh | Container runc, thao tác tay | write18-pdflatex, write18-xelatex | Lệnh bị disabled, không tạo SHELL_EXECUTED |
| INT-LATEX-001-AC01 | Đạt runc; runsc chưa tự xác minh | Container runc, thao tác tay | default-xelatex | PDF, main.bbl/main.blg, natbib đạt |
| INT-LATEX-002-AC01 | Đạt runc; runsc chưa tự xác minh | Container runc, thao tác tay | write18 và texmf-hardening | Engine gọi trực tiếp vẫn vô hiệu shell escape; các biến hardening đúng |
| INT-DIAGRAM-002-AC01 | Đạt runc; runsc chưa tự xác minh | Container runc, thao tác tay | mermaid/test.sh › external-image | Lỗi network_blocked, URL có trong log, không để artifact |

Ticket không có UI. Không áp dụng sires-ui-review. Không kiểm staging hoặc controller/pool của PID khác.

### Lệnh đã chạy

Các đường dẫn tương đối dưới đây tính từ bản xuất commit PR #181.

| Lệnh/kiểm | Kết quả độc lập |
| --- | --- |
| `git ls-remote origin refs/pull/181/head refs/pull/189/head refs/heads/develop` | Xác minh đúng các commit nêu trên; head #181 không đổi khi kiểm lại |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00054 --result` | KẾT QUẢ ĐỦ, 0 cảnh báo |
| `node scripts/docs/add-license.mjs --check` | 0 file thiếu thông báo giấy phép |
| `node scripts/docs/update-index.mjs --check` | Chỉ mục, taskboard khớp |
| `node --check` cho parse.mjs và render.mjs | Đạt |
| `bash -n` cho hai test.sh qua WSL | Đạt |
| `bash apps/sandbox-runner/sandbox/mermaid/test.sh --runtime runc` | Build image mới từ Dockerfile PR; 8/8 ca đạt, 0 failing cases, exit 0; gồm đối chứng Chromium No usable sandbox |
| `bash apps/sandbox-runner/sandbox/latex/test.sh --runtime runc` | Build image mới từ Dockerfile PR; 15/15 ca đạt, 0 failing cases, exit 0. Ca loop bị SIGKILL tại deadline, được script xác minh và quy về exit 124 như kỳ vọng |
| Đọc `/opt/sires/packages.tsv` từ hai image mới bằng docker run không mạng/rootfs chỉ đọc/UID 65532, đối chiếu bằng Compare-Object với evidence/sires-sandbox-*-packages.tsv | Manifest Debian cả hai image khớp, không có dòng lệch |
| `docker info` trên Ubuntu WSL | Docker 29.6.1; kernel 6.6.87.2; runtime chỉ runc và io.containerd.runc.v2 |
| `docker run --rm --runtime runsc --network=none --read-only --user 65532:65532 --entrypoint /bin/true sires-sandbox-mermaid:mermaid11.12.0-1` | Không chạy được: unknown or invalid runtime name: runsc. Hai suite runsc chưa tự chạy; không thay cấu hình Docker/máy để tạo kết quả đạt |
| `pnpm.cmd nx run-many -t lint typecheck test build --projects=@sires/sandbox-runner` | Không chạy được: nx not found trong bản xuất chưa cài dependencies. Lệnh pnpm qua .ps1 cũng bị execution policy của máy chặn; đã thử .cmd. Chưa xác nhận các target bằng thực thi độc lập |
| check-tracks | Không dùng diff của nhánh contracts để kết luận ranh giới PR #181; rà Output trực tiếp trên mã PR, không kết luận lịch sử thay đổi ngoài phạm vi từ checkout sai |

### Lệch với Self-QC

Dev ghi 46/46 ca trên runc và runsc. QC đã đọc các log `evidence/qc1-*`: runsc Mermaid có Namespace và Seccomp-BPF, log LaTeX có ca loop bị deadline và 0 failing cases. Đây vẫn là bằng chứng Dev cung cấp. Máy QC không có runsc nên chưa xác nhận độc lập phần đó và không ghi 46/46 đạt. Log Dev gắn commit `2509100e8dae248e2c609d4b97039ab6b01c881e`; head đang kiểm là b35cbd1, fixture đọc trạng thái Chromium đã sửa globalThis.document. Cần kiểm runsc tại head hiện tại sau đồng bộ H10.

### Việc còn lại, theo thứ tự phụ thuộc

1. PO xử lý PR #189/H10; Dev đồng bộ PR #181 theo develop và ghi commit mới (G6).
2. QC chạy hai test.sh --runtime runsc trên môi trường đã có runtime, dùng đúng head mới và lệnh README, không wrapper nghiệm thu riêng. Máy hiện tại chưa đáp ứng điều kiện này.
3. Kiểm lint/typecheck/test/build trên đúng head bằng môi trường có dependencies hoặc xác minh CI; cập nhật báo cáo vòng tiếp theo trước khi kết luận có thể merge/nghiệm thu.

### Đề xuất cho PO

Chưa chốt nghiệm thu PR #181 ở vòng này. Phần code đã hiện diện và bộ kiểm runc hỗ trợ các AC; điểm còn lại là hồ sơ H10 và các kiểm độc lập chưa thực hiện được. Không yêu cầu viết lại hai image. Không sửa docs, code, Self-QC hoặc report của Dev, không commit/push và không đăng bình luận lên PR.
