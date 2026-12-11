# PID-00052 — Self-QC của Dev

**Kết luận:** Đạt. Kiểm thử Research với PostgreSQL và stub sau khi S07/S08 được mở lại. Chờ QC độc lập.

- **Ticket:** [PID-00052](../../../docs/tickets/issues/PID-00052/index.html) · **Báo cáo:** [report.md](report.md) · **Triển khai:** [implement.md](implement.md)
- **Cập nhật:** 11/12/2026

## Lần 1 — 07/12/2026

## 1. Lệnh

| Lệnh | Kết quả |
| --- | --- |
| `pnpm --filter @sires/contracts run build` | Đạt từ mã nguồn tại commit PID-00163. |
| `pnpm --filter @sires/research run typecheck`, `lint`, `build` | Đạt trên nhánh tích hợp. |
| `pnpm --filter @sires/research exec vitest run --maxWorkers=3` | Lượt toàn suite đầu tiên: 67 đạt, 2 lỗi test. Đã sửa kỳ vọng routing key thành chữ thường và đồng bộ fixture cho ca đọc liên kết artifact/claim. Sau khi sửa, hai lượt kiểm lại đạt 17/17 với các suite chức năng và 4/4 với suite sự kiện và client. Lượt mở rộng fixture cho consumer, ngữ cảnh, truy xuất và tìm kiếm đạt 11/11. Các lượt có ca trùng nhau. |
| `pnpm nx affected -t lint typecheck test build` | Chưa chạy toàn workspace. Đã kiểm riêng Research và build Contracts từ commit phụ thuộc. |
| `node scripts/docs/add-license.mjs --check` | 0 file thiếu giấy phép. |
| `git ls-files -m -o --exclude-standard \| node scripts/development/check-tracks.mjs --stdin` | Mã research và hồ sơ thực thi repo. Phần contracts thuộc commit cha của nhánh tích hợp. |

## 2. AC → test

| AC | Test hoặc bằng chứng kiểm |
| --- | --- |
| PID-00052-AC01 | `evidence.batch.spec.ts` kiểm mục Trusted và Pending Approval trong cùng lô. |
| PID-00052-AC02 | `replica.consumers.spec.ts` kiểm Stale, bản cũ và inbox. `evidence.rules.spec.ts` kiểm chỉ Active được liên kết. |
| EVID-INSPECTOR-001-AC01, UX-EVID-001-AC01 | `evidence.context.spec.ts` kiểm offset, ngữ cảnh, claim và artifact. |
| EVID-INSPECTOR-001-AC02 | `evidence.status.spec.ts` kiểm loại, lý do của claim và khôi phục. `evidence.events.spec.ts` kiểm payload audit và sự kiện trạng thái. |
| EVID-RETRIEVAL-001-AC01, EVID-RETRIEVAL-001-AC03, INT-VECTOR-002-AC01 | `evidence.retrieval.spec.ts` kiểm scope, reference thu hồi và truy xuất rỗng. |
| EVID-RETRIEVAL-001-AC02, DATA-PROV-001-AC01 | `evidence.batch.spec.ts` kiểm cắt nguyên văn, provenance và lưu input. `evidence.retrieval.spec.ts` kiểm lưu ứng viên. |
| CTX-ISOLATION-001-AC01, CTX-ISOLATION-001-AC02 | Test lô khác tài khoản, cách ly RLS, danh sách evidence và đọc ngữ cảnh. |
| WS-SEARCH-001-AC01, WS-SEARCH-001-AC02 | `search.spec.ts` kiểm tài khoản, project, Archived/xóa mềm và xử lý từ khóa như văn bản. `app.module.spec.ts` kiểm caller. |
| LIB-LIFECYCLE-001-AC01 | Consumer cập nhật evidence Active theo account và reference. Test mô phỏng bốn evidence Active ở hai project, một evidence Excluded và một claim liên kết. |

## 3. Edge case

- S07 kiểm trích dẫn lặp sau ký tự ngoài BMP, từ chối theo từng mục, rollback toàn lô khi offset sai, gọi lại sau rollback, phát audit khi gặp reference tài khoản khác, ghi mục trùng, project Archived và lô rỗng.
- S08 kiểm tra vị trí đúng, vị trí sai hoặc thiếu một đầu, nội dung quote lệch, quote lặp, tài khoản khác, phụ thuộc lỗi và trường rỗng `manuscriptUsages`.
- S01–S06 và S09 có test quy tắc trạng thái, cột Drizzle, outbox rollback, client, inbox, khôi phục, truy xuất, phân trang và tìm kiếm. Bảng dưới ghi rõ EC nào được kiểm bằng test và EC nào chỉ mới kiểm tra mã.

| EC | Tình huống | Bằng chứng |
| --- | --- | --- |
| EC01 | Chỉ Active liên kết được | Test quy tắc trạng thái |
| EC02 | Từ chối chuyển trạng thái ngoài PRD | Test state machine |
| EC03 | Payload sự kiện đúng hợp đồng | Test event và kiểu AsyncAPI |
| EC04 | Rollback outbox | Test rollback PostgreSQL |
| EC05 | Bỏ giao trùng | Test consumer inbox |
| EC06 | Bỏ bản cũ | Test consumer version |
| EC07 | Thu hồi làm evidence Active thành Stale | Test consumer hai project |
| EC08 | Trusted lại giữ evidence Stale | Test consumer |
| EC09 | Bỏ chọn chặn ghi mới | Kiểm điều kiện scope Active trong mã |
| EC10 | Xóa reference làm evidence Stale | Kiểm nhánh reference.deleted trong mã |
| EC11 | Project lifecycle cập nhật bản sao | Kiểm handler trong mã |
| EC12 | Sự kiện đầu tiên tạo bản sao | Kiểm dùng applyReplica trong mã |
| EC13 | Loại evidence Active | Test đổi trạng thái |
| EC14 | Từ chối loại từ trạng thái khác | Test đổi trạng thái |
| EC15 | Khôi phục evidence Excluded | Test đổi trạng thái |
| EC16 | Từ chối khôi phục từ trạng thái khác | Test state machine và kiểm controller |
| EC17 | Khôi phục cần reference Trusted | Test đổi trạng thái |
| EC18 | Project Archived chỉ đọc | Test đổi trạng thái và truy xuất |
| EC19 | Cách ly account và project | Test danh sách, ngữ cảnh và phạm vi truy xuất |
| EC20 | Danh sách lọc và phân trang | Test danh sách theo cursor |
| EC21 | Truy xuất rỗng không tạo evidence | Test truy xuất |
| EC22 | Bỏ ứng viên ngoài phạm vi | Test truy xuất |
| EC23 | Danh sách reference chỉ thu hẹp phạm vi | Test truy xuất |
| EC24 | Lưu ứng viên khi yêu cầu persist | Test truy xuất |
| EC25 | Lỗi Knowledge và rollback idempotency | Test truy xuất và ghi lô |
| EC26 | Kiểm thân yêu cầu truy xuất | Kiểm điều kiện controller trong mã |
| EC27 | Giới hạn số mục trong lô | Test HTTP với 101 mục |
| EC28 | Gửi lại cùng idempotency key | Test ghi lô |
| EC29 | Reference không Trusted bị từ chối theo mục | Test ghi lô có mục hợp lệ xen lẫn |
| EC30 | Mục khác tài khoản bị từ chối và ghi audit | Test ghi lô |
| EC31 | Quote không khớp bị từ chối theo mục | Test ghi lô |
| EC32 | Lưu quote nguyên văn theo code point | Test quote lặp và emoji |
| EC33 | Chặn caller ngoài hợp đồng | Test HTTP với service token |
| EC34 | Project Archived từ chối toàn lô | Test ghi lô |
| EC35 | Ghi các mục trùng | Test ghi lô |
| EC36 | Lưu provenance và chỉ mục input | Test ghi lô và định dạng API sau khi đọc |
| EC37 | Lỗi phụ thuộc giảm dữ liệu ngữ cảnh | Test ngữ cảnh |
| EC38 | Thiếu chunk bỏ before và after | Kiểm nhánh không tìm thấy chunk trong mã |
| EC39 | Evidence Stale có lý do | Test ngữ cảnh |
| EC40 | Cắt ngữ cảnh theo code point | Test vị trí sau emoji |
| EC41 | manuscriptUsages rỗng | Test ngữ cảnh |
| EC42 | Kiểm q của tìm kiếm | Test HTTP q rỗng |
| EC43 | Phạm vi tìm kiếm theo account và project | Test tìm kiếm |
| EC44 | Kết quả tìm kiếm rỗng | Test tìm kiếm |
| EC45 | Dấu câu xử lý như văn bản thường | Test tìm kiếm |

## 4. Tự kiểm

- [x] Sửa mã Research và hồ sơ của PID. Dùng package contracts qua commit phụ thuộc.
- [x] Đọc/ghi theo RLS và giao dịch scoped theo tài khoản. Phát sự kiện cùng giao dịch.
- [x] Giữ nguyên migration và tài liệu nguồn. Hiện thực phương án tạm theo báo cáo.

## 5. Tự đối chiếu

| G | Loại | Mức | Mô tả | Bằng chứng | Đã xử lý |
| --- | --- | --- | --- | --- | --- |
| G1 | partial | MEDIUM | Fixture chưa bao phủ riêng đủ 45 EC và chưa chạy hội tụ với Knowledge/Library thật. | `specs/scope.html`, `specs/acceptance.html`, các suite Research | Kiểm luồng Research với stub và PostgreSQL. |
| G2 | partial | MEDIUM | Quyết định tạm S07/S08 chờ PO xác nhận để cập nhật nguồn. | `report.md` mục 5 và 6 | Mã triển khai theo quyết định tạm, trên commit phụ thuộc PID-00163. |

## Lần 2 — 08/12/2026

- Theo QC #186, rút S07/S08 và helper PID-00163 khỏi diff. Kiểm HTTP xác nhận hai endpoint chưa được đăng ký khi còn chờ H11.
- Diff với `develop` chỉ còn mã Research và hồ sơ PID-00052. Bản vá cross-spawn đã vào `develop` qua #184. Cấu hình Vitest trong CI theo `develop`.
- `pnpm nx run-many -p @sires/research -t lint typecheck test build --parallel=1 --skip-nx-cache` đạt. Vitest chạy 61/61 test trong 11 file với PostgreSQL và stub cho các lời gọi phụ thuộc.
- Kiểm hồ sơ PID-00052 và `--result` đạt, 0 cảnh báo. Kiểm giấy phép và chỉ mục tài liệu đều đạt.
- Kiểm tra hội tụ với Knowledge và Library thật vẫn mở. QC ghi nhận các đường gọi thật trả 404.

## Lần 3 — 11/12/2026

- H11 đã gỡ. Đầu nhánh chứa merge commit `bcaeab4c` của #185. S07/S08 gọi helper code point từ `@sires/contracts`.
- `pnpm nx affected -t lint typecheck test build --base=origin/develop --head=HEAD --parallel=2` đạt với cache tắt. Nx chọn Research và 4 tác vụ phụ thuộc. Vitest đạt 71/71 test trong 13 file với PostgreSQL và stub.
- S07 kiểm quote nguyên văn có ký tự ngoài BMP, provenance, mục bị từ chối, lô rỗng, trùng mục, project Archived, rollback và dùng lại key, từ chối key cũ với thân khác, audit khi reference thuộc tài khoản khác. Kiểm HTTP xác nhận quyền gọi, giới hạn lô và yêu cầu key.
- S08 kiểm ngữ cảnh Unicode, khớp nguyên văn duy nhất cho evidence cũ, offset sai, thiếu chunk, lỗi dependency, evidence Stale, claim, artifact version và phạm vi tài khoản/project. Kiểm HTTP xác nhận route và quyền gọi.
- [CI lần đầu](https://github.com/toilatrung/sires/actions/runs/48712006510) phát hiện đối số phạm vi bị truyền nhầm vào thao tác lọc chunk. Đã chuyển đối số sang lời gọi `verifyQuotes`; test lô ghi kiểm phạm vi của cả hai lời gọi Knowledge.
- Chưa chạy lại hội tụ với dịch vụ thật trong lượt này. Việc đó thuộc PH-06.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
