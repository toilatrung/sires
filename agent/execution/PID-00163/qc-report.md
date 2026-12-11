# PID-00163 — Báo cáo QC độc lập

**Kết luận mới nhất:** Có thể nghiệm thu PID-00163 — 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW (Lần 1, 09/12/2026, PR #185, commit 8def556f22f1ec98089e2d41f7d43fb108916dc4). S01 đáp ứng O1–O4, AC01–AC02 và EC01–EC10. Contracts test 23/23 đạt, gồm 9/9 test Unicode; lint, typecheck, build và kiểm export sau build đạt.

- **Ticket:** [PID-00163](../../../docs/tickets/issues/PID-00163/index.html)
- **PR:** [#185](https://github.com/toilatrung/sires/pull/185)
- **Kết quả của Dev:** [report.md](report.md), [implement.md](implement.md), [self-qc.md](self-qc.md)

QC chỉ ghi báo cáo này, không sửa mã, docs hoặc hồ sơ Dev.

## Lần 1 — 09/12/2026 · spec-converge-skill — PR #185

Người chạy: congminh1705. Nhánh `contracts/pid-00163-code-point`, commit `8def556f22f1ec98089e2d41f7d43fb108916dc4`. GitHub API xác nhận đây là head PR #185 lúc bắt đầu và lúc hoàn tất kiểm tra. QC trong Git worktree `D:/sires/.sires/worktrees/pid-00163`, trạng thái sạch trước khi tạo báo cáo. Không dùng mã ở nhánh manuscript hoặc sandbox-runner để kết luận PID này.

Nguồn ý định: ticket, specs/brief.html, scope.html, acceptance.html và S01-code-point-helpers.html; H1–H4, PC-07 C7, PC-08 mục 00052.C1 và hợp đồng ClaimAnchor. Không có specs/index.html là ngoại lệ H3 đã được PO chốt, không phải thiếu hồ sơ.

### Khoảng trống

**Đã hội tụ.** Không tìm thấy khoảng trống missing, partial, contradicts hoặc unrequested cần Dev khắc phục trong phạm vi ticket. Không phát hiện CRITICAL/HIGH/MEDIUM/LOW.

### AC → Output → slice → test

| AC | Output/slice | Bằng chứng | Mức kiểm và kết quả |
| --- | --- | --- | --- |
| PID-00163-AC01 | O1, O2, O3, O4 / S01 | scripts/code-point.spec.mjs › slices the original code points with an exclusive end; never splits a surrogate pair; keeps the text unnormalized | Unit test tự chạy đạt; smoke qua entry point đã build cũng cắt đúng emoji/chữ Hán mở rộng và giữ chuỗi nguồn |
| PID-00163-AC02 | O1, O2, O3, O4 / S01 | scripts/code-point.spec.mjs › converts every code point boundary in both directions; rejects negative, non-integer and unsafe offsets; rejects positions past the end and reversed intervals; rejects UTF-16 indices inside surrogate pairs | Unit test tự chạy đạt; smoke bản build đổi 3 code point ↔ 5 code unit và từ chối index 2 giữa cặp surrogate bằng RangeError |

2/2 AC có test đạt; S01 là slice duy nhất. Các AC requirement của PID-00052/PID-00078 và việc tích hợp vào research/web nằm ngoài phạm vi, không coi là phần thiếu của helper.

### Edge case và rà mã

| Nhóm | Bằng chứng và kết quả |
| --- | --- |
| EC01–EC02 | Mẫu A😀𠀀e + dấu U+0301 + Z: cắt nửa mở đúng đoạn, biên không tách surrogate pair; ba test cắt/biên/NFC-NFD đạt |
| EC03–EC04 | Vị trí đầu/cuối, khoảng rỗng tại mọi biên và chuỗi rỗng 0 ↔ 0 hợp lệ; vị trí 1 của chuỗi rỗng bị RangeError |
| EC05–EC06 | Âm, phân số, NaN, Infinity, vượt safe integer, sai kiểu (string, undefined, Symbol), vượt chiều dài và start > end đều bị RangeError ở các hàm/biên liên quan |
| EC07 | UTF-16 index 2 và 4 nằm trong cặp surrogate của mẫu bị RangeError, không làm tròn |
| EC08 | High surrogate và low surrogate đơn lẻ đều được tính là một code point, giữ nguyên khi cắt |
| EC09–EC10 | Dấu kết hợp được đếm riêng; không gộp grapheme và không normalize NFC/NFD |

- O1: `libs/ts/contracts/src/code-point.ts:5` kiểm Number.isSafeInteger và không âm. codePointToUtf16Index ở dòng 12 duyệt từng code point, cộng character.length để có chỉ số UTF-16 và chấp nhận vị trí cuối. utf16IndexToCodePoint ở dòng 26 từ chối vượt text.length và vị trí bị bước duyệt vượt qua trong surrogate pair. sliceByCodePoint ở dòng 42 đổi hai biên rồi cắt trên chuỗi nguồn, từ chối khoảng đảo. Không I/O, trạng thái hoặc dependency mới.
- O2: `libs/ts/contracts/src/index.ts:5` giữ export type từ generated; dòng 6 export đủ ba giá trị runtime. Không chỉnh tay generated hoặc đổi hợp đồng.
- O3/O4: test đúng đường dẫn `libs/ts/contracts/scripts/code-point.spec.mjs`, dùng node:test và node:assert/strict; package.json thêm đúng test vào script hiện hữu, không thêm dependency/test runner.
- Hai fixture sinh kiểu/drift bổ sung chép code-point.ts vì index.ts nay có runtime export tới module này. Thay đổi ở scripts/generate.spec.mjs và scripts/check-drift.spec.mjs thuộc luồng contracts, cần để kiểm entry point thực tế, không phát sinh tính năng ngoài ticket. Suite 23/23 xác nhận các kiểm cũ vẫn đạt.

### Lệnh đã chạy

Môi trường Windows, Node v24.22.3, pnpm 10.34.9. Không cần Docker cho các AC helper. Suite contracts hiện hữu có kiểm Python qua uv; lượt này đã chạy và đạt, không skip.

```powershell
$env:NX_DAEMON='false'
$env:NX_ISOLATE_PLUGINS='false'
pnpm.cmd nx run-many -t lint typecheck test build --projects=@sires/contracts --skip-nx-cache --outputStyle=static
```

| Lệnh/kiểm | Kết quả thật |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile` | Exit 0, lockfile khớp, Already up to date; không sửa manifest/lockfile |
| Nx run-many bốn target như trên | Exit 0; lint, typecheck, test, build và task contracts:generate-ts đều đạt, không dùng cache |
| contracts:test qua node --test | 23 tests, 23 pass, 0 fail, 0 cancelled, 0 skipped; gồm 9 test Unicode và ca Python drift/generate hiện hữu |
| `node --test libs/ts/contracts/scripts/code-point.spec.mjs` | Chạy độc lập bổ sung: 9/9 pass, 0 skip |
| `node -e` require ./libs/ts/contracts/dist/index.js và kiểm ba export | In function function function; assertion cắt emoji/chữ Hán, chuyển đổi hai chiều và RangeError giữa surrogate pair đều đạt |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00163 --result` | KẾT QUẢ ĐỦ, 0 cảnh báo |
| `node scripts/development/check-tracks.mjs --base origin/develop` | tracks touched: contracts, repo; mã triển khai/test trong contracts, hồ sơ thực thi trong agent/execution/PID-00163 |
| `node scripts/docs/add-license.mjs --check` | 0 file thiếu thông báo giấy phép trong worktree |
| `node scripts/docs/update-index.mjs --check` | Chỉ mục, danh sách PID và taskboard khớp |
| `git diff --check`, trạng thái worktree sau kiểm | Sạch whitespace; không đổi tracked source/dependencies/docs trước khi viết qc-report.md |
| `git merge-base --is-ancestor origin/develop HEAD` | Exit 0; develop cedb26a88809441da9bbfeeeb05d2c31825d0c27 đã có trong head PR tại lúc kiểm |

Log Nx đầy đủ lưu cục bộ ở checkout chính: `.sires/qc-pid163-nx.log`. Có cảnh báo MODULE_TYPELESS_PACKAGE_JSON khi Node nạp trực tiếp .ts, cảnh báo tên model Python và FORCE_COLOR/NO_COLOR; các target vẫn exit 0. Nx cũng in “detected a flaky task” cho contracts:test theo metadata của Nx; lượt QC hiện tại không có ca fail hoặc retry, 23/23 đã hoàn tất. Không coi cảnh báo này là bằng chứng test hiện tại trượt, cũng không khẳng định mọi môi trường đều hết khả năng chập chờn.

Không chạy lại nx affected toàn monorepo trong vòng QC này; không lấy lời khai 64 tác vụ WSL trong Self-QC làm kết quả tự chạy. Đã đọc [checks của PR #185](https://github.com/toilatrung/sires/pull/185/checks) đúng head 8def556f: build, typescript, tracks và docs đều completed/success. Đây là bằng chứng CI, tách biệt lượt chạy cục bộ.

### Lệch với Self-QC và điều kiện Git

- Dev ghi 23/23 test, 9/9 Unicode, bốn target và export đạt; QC đã tự xác nhận trên head 8def556f, không chỉ dựa vào báo cáo hoặc CI.
- Hồ sơ Dev còn ghi commit cũ 163a371b bị unsigned. GitHub API hiện trả 7/7 commit của PR #185 verified=true, reason=valid, gồm head 8def556f. Ghi chú unsigned không còn phản ánh PR hiện tại; không yêu cầu ký lại hoặc force-push trong vòng QC này.
- Quyết định H3 về hồ sơ không có spec 7 mục được áp dụng đúng. Không phát sinh khoảng trống vì thiếu specs/index.html.

### Việc còn lại, theo thứ tự phụ thuộc

Không có việc khắc phục bắt buộc của PID-00163 được phát hiện. Sau khi PO merge, PID-00052 S07/S08 và PID-00078 tích hợp helper theo phụ thuộc đã chốt; việc sửa web locateClaims do PID luồng web được PO giao. Không yêu cầu sửa service/web ngay trong PR này.

### Đề xuất cho PO

Có thể xem xét merge/nghiệm thu PID-00163 trên commit đã kiểm. Dev có thể đồng bộ ghi chú commit/unsigned trong report.md và self-qc.md để người đọc không nhầm, nhưng QC không sửa hồ sơ Dev. Không kết luận việc tích hợp helper vào service, claim locator hoặc giao diện đã hoàn tất. Vòng này chỉ tạo qc-report.md, không commit/push, comment PR hoặc merge.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
