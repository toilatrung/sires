# PID-00045 — Self-QC của Dev

**Kết luận:** Chưa đạt — phần "vào dead-letter" của EC04, EC06 chờ sửa `EventConsumer` của platform (G1). Mọi AC đạt ở mức cục bộ.

- **Ticket:** [PID-00045](../../../docs/tickets/issues/PID-00045/index.html) · **Báo cáo:** [report.md](report.md) · **Triển khai:** [implement.md](implement.md)
- **Cập nhật:** 09/12/2026 (Lần 4, mã ở `01f4394`; mục 1–5 là Lần 1, mã ở `194a22e`)
- **Môi trường:** Linux, Node 22.23.3 (repo ghi Node 24 ở `.nvmrc`); PostgreSQL 16 và RabbitMQ 4.4.1 thật qua Testcontainers.

## 1. Lệnh

| Lệnh | Kết quả |
| --- | --- |
| `check-pid.mjs PID-00045` | Thoát 0: ĐỦ để thực thi, 8 AC, 26 edge case, 0 cảnh báo |
| `pnpm nx affected -t lint typecheck test build --base=0ac99ed --parallel=2` | **Thoát 1.** Task lỗi duy nhất: `@sires/web:test`, 1 ca ở `src/shell/api.spec.ts` ("expected Blob … to be an instance of Blob"). Chạy riêng vẫn lỗi; nhánh này không đổi file nào ở `apps/web`, `libs`. Chưa chạy lại trên Node 24 |
| `@sires/audit:test` trong lượt trên | 5 file, 74 đạt, 2 `todo` |
| Nhóm `nhận`, chạy lặp 4 lần | 4 lần đều 13 đạt, 2 `todo` |
| `node scripts/development/check-tracks.mjs --base origin/develop` | Thoát 0: `audit, docs, repo`. `docs` là DDL và database 9.1 (O10), `repo` là `pnpm-lock.yaml` |
| `node scripts/docs/add-license.mjs --check` | Thoát 1: 2 file `libs/py/sires_common/.pytest_cache/` do test sinh, không thuộc ticket; file của ticket đủ |
| `node scripts/docs/update-index.mjs --check`, `git diff --check` | Đạt |
| `helm template` chart chung với `apps/audit/deploy/values.yaml`, image `alpine/helm:3.19.0` | Thoát 0: ServiceAccount, Service, Deployment, Job migration |
| Smoke cục bộ, project compose riêng `sires-p45` (chỉ `postgres`, `rabbitmq`), `local:migrate audit`, `local:services audit` | Áp 2 migration; `/health` 200; sự kiện đăng thử hiện ở `GET /me/audit-events`; `limit=0` 400, DELETE 405, thiếu token 401, project lạ 200 rỗng. Đã gỡ project và volume của nó |

Lượt `nx affected` đầu (ở `e63f8bb`) có thêm một ca audit lỗi, `khởi động khi chưa có broker`: "tuple concurrently updated". Nguyên nhân ở test: `GRANT`
gọi lặp ở ca trước còn chạy khi ca sau `TRUNCATE`. Sửa ở `194a22e`.

## 2. AC → test

| AC | Test | Kết quả |
| --- | --- | --- |
| PID-00045-AC01 | `events.spec.ts` › nhận › trùng id chỉ một dòng | đạt |
| PID-00045-AC02 | `events.spec.ts` › api › không sửa xóa qua API | đạt |
| CTX-AUDIT-001-AC01 | `events.spec.ts` › api › /me trả sự kiện duyệt reference | đạt |
| CTX-AUDIT-001-AC02 | `events.spec.ts` › api › actor agent kèm agentRunId (gồm `provider`, `model`) | đạt |
| CTX-AUDIT-001-AC03 | `events.spec.ts` › nhận › bỏ category và trường lạ của nguồn; nhận › không log payload; api › sự kiện Provider Connection không chứa key | đạt |
| CTX-AUDIT-001-AC04 | `events.spec.ts` › api › không sửa xóa qua API | đạt |
| CTX-AUDIT-001-AC05 | `events.spec.ts` › api › sự kiện 2 năm vẫn còn | đạt |
| DATA-AUDIT-001-AC01 | `events.spec.ts` › api › thu hồi Reference có Trusted → Revoked và lý do | đạt |

Sự kiện do test tự đăng lên broker, không qua service nguồn hay gateway thật.

## 3. Edge case

| # | Trạng thái | Cách giải quyết (test) hoặc lưu ý (vì sao, ai xử lý) |
| --- | --- | --- |
| EC01 | đã giải quyết | nhận › trùng id chỉ một dòng |
| EC02 | đã giải quyết | nhận › cùng id nội dung khác giữ bản đầu |
| EC03 | đã giải quyết | nhận › lệch thứ tự; api › phân trang ổn định |
| EC04 | **chưa đạt đủ** | Không lưu, rollback, giao lại, log: đạt (nhận › thiếu actor không lưu, được giao lại). Vào dead-letter: chưa đạt, `it.todo`; chờ sửa `EventConsumer` (report.md mục 6) |
| EC05 | đã giải quyết | nhận › vỏ sai không lưu (vào dead-letter thật) |
| EC06 | **chưa đạt đủ** | Không lưu, rollback, giao lại: đạt (nhận › dữ liệu không khớp vỏ). Vào dead-letter: như EC04 |
| EC07 | đã giải quyết | nhận › bỏ category và trường lạ của nguồn |
| EC08 | đã giải quyết | nhận › summary dài bị cắt |
| EC09 | đã giải quyết | nhận › không log payload |
| EC10 | đã giải quyết | nhận › lỗi một lần rồi giao lại |
| EC11 | đã giải quyết | nhận › khởi động khi chưa có broker (phần mất kết nối giữa chừng là test của platform) |
| EC12 | đã giải quyết | nhận › không nhận account.created |
| EC13 | đã giải quyết | api › project khác tài khoản trả rỗng |
| EC14 | đã giải quyết | api › /me chỉ cấp tài khoản |
| EC15 | đã giải quyết | api › cách ly tài khoản |
| EC16 | đã giải quyết | api › tham số sai trả 400 |
| EC17 | đã giải quyết | api › phân trang ổn định |
| EC18 | đã giải quyết | api › lọc thời gian |
| EC19 | đã giải quyết | api › token không phải gateway bị từ chối |
| EC20 | đã giải quyết | api › không sửa xóa qua API |
| EC21 | đã giải quyết | api › sự kiện 2 năm vẫn còn |
| EC22 | đã giải quyết | smoke cục bộ: sự kiện hiện ở `/me/audit-events` sau 371 ms |
| EC23 | đã giải quyết | category › sự kiện chưa có nhóm; category › bảng thật khớp OQ-124 |
| EC24 | đã giải quyết | category › lọc nhiều nhóm |
| EC25 | đã giải quyết | category › đổi bảng áp cho sự kiện cũ; category › bảng thật khớp OQ-124 |
| EC26 | đã giải quyết | category › apr xét trước action; category › bảng thật khớp OQ-124 |
| Mới | đã giải quyết | `from`, `to` có độ lệch múi giờ PostgreSQL không nhận, năm 0000, ký tự NUL trong `objectType`: trả kết quả đúng hoặc 400, không 500 (api › lọc thời gian, api › tham số sai trả 400) |

## 4. Tự kiểm

- [x] Mọi slice đã chạy lệnh ở mục "Kiểm", kết quả ở trên.
- [x] Agent đề xuất, System kiểm soát, Researcher quyết định: audit chỉ lưu và đọc, không có thao tác APR.
- [x] Chuyển trạng thái: không áp dụng. Actor bắt buộc theo ActorRef.
- [x] Dữ liệu trong phạm vi tài khoản và project (RLS, điều kiện truy vấn).
- [x] Không gọi model; log không chứa payload, key hay DSN.
- [x] Không import mã, không đọc database của service khác.
- [x] Không phát sự kiện; bên nghe xử lý trùng đúng.
- [x] Migration là file mới; schema khớp DDL (`migration.spec.ts`); không sửa migration đã có.
- [x] Giao diện: không áp dụng.
- [x] `docs/` chỉ sửa hai file O10 cho phép; không sửa file sinh tự động hay luồng khác.
- [x] Không làm việc ngoài phạm vi.
- [x] Không còn mã gỡ lỗi; hai `it.todo` có chủ (G1).
- [ ] Không còn khoảng trống CRITICAL, HIGH: **còn G1**.

## 5. Tự đối chiếu (spec-converge-skill, DEC-58)

| G | Loại | Mức | Mô tả | Bằng chứng (file:dòng, lệnh) | Đã xử lý |
| --- | --- | --- | --- | --- | --- |
| G1 | partial | HIGH | EC04, EC06, spec 4.7: message bị handler từ chối được giao lại mãi, không vào dead-letter theo `x-delivery-limit` | `libs/ts/platform/src/inbox/consumer.ts` (`process()`, `nack` giao lại); số đo ở report.md mục 6 | Chưa. Sửa ở PR riêng của platform; merge xong thì thay hai `it.todo` bằng test dead-letter thật |
| G2 | partial | MEDIUM | S05 yêu cầu action mẫu cho mỗi nhóm; `decision`, `change` chưa có mục trong bảng thật | `audit-category.ts:29`; không có `emitAudit(` nào trong `apps/` của `develop` | Không tự đặt tên. Cơ chế hai nhóm kiểm bằng bảng thử; để PO và luồng nguồn cho tên |
| G3 | partial | LOW | Ca EC04 đang chạy có tên khác `acceptance`/`scope` ("thiếu actor không lưu, được giao lại"); tên đúng spec đang là `it.todo` | `events.spec.ts` | Về đúng tên khi đóng G1 |

## Lần 2 — 08/12/2026

Sửa theo QC độc lập của sires-w2 trên `0c00090` (4 LOW; dead-letter vẫn là HIGH, G1 ở mục 5). Mã ở `9c84287`.

| Phát hiện | Đã sửa | Test và cách thử |
| --- | --- | --- |
| QC-G1 LOW: U+0000, `objectVersion` 2147483648, `at` "+18:00" và năm 0000 qua schema, PostgreSQL mới từ chối | Từ chối ở schema (`audit-recorded.ts`); kết quả vẫn là không lưu, log nêu tên trường. Thêm surrogate lẻ trong `actor.component` (jsonb không nhận) | `nhận › giá trị PostgreSQL không lưu được…`: đỏ trên mã cũ; `nhận › giá trị ở biên vẫn được lưu` |
| QC-G2 LOW: PATCH merge-patch trả 415, JSON hỏng hay DELETE không body trả 400 | Middleware của module bỏ header mô tả body (`events.module.ts`), không đụng platform | `api › method ghi trả 405 dù body…`: đỏ trên mã cũ (415). Thử thêm qua HTTP thật bằng test tạm (body 3 MB, chunked, dùng lại kết nối): 405, request sau 200 |
| QC-G3 LOW: hai lớp cách ly che cho nhau | Thêm hai test, mã không đổi | Đọc bằng `_system` → `đọc bằng _app…` đỏ; bỏ điều kiện tài khoản → `truy vấn tự lọc…` đỏ |
| QC-G4 LOW: bỏ `consumer.stop()` không test nào đỏ | Thêm một test, mã không đổi | Bỏ lời gọi → `service dừng thì consumer rời queue` đỏ (`consumerCount` 1) |

Mỗi đột biến làm đỏ đúng một ca, đã trả lại mã.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx run-many -t lint typecheck build test -p @sires/audit --skip-nx-cache` | Thoát 0; test: 80 passed | 2 todo (82) |
| `node scripts/development/check-tracks.mjs --base 0ac99ed` | `audit, docs, repo`, như Lần 1 |
| `pnpm nx affected` | Không chạy lại: lần này chỉ đổi `apps/audit/src/events` |

Chưa đạt, như Lần 1: EC04, EC06 phần vào dead-letter (hai `it.todo`).

## Lần 3 — 08/12/2026

Sửa theo QC của sires-w1 trên `60ff43d` (đạt, 4 LOW). Mã ở `1111ac8`; sau đó merge `origin/develop` `bfa1720` (`41d5ad8`).

| Phát hiện | Đã sửa | Test và cách thử |
| --- | --- | --- |
| QC-G1 LOW: bỏ `content-length` làm mất giới hạn body, POST 200 MB được nhận hết | Request có body nhận `Connection: close`; server đóng sau phản hồi | `api › method ghi có body lớn…` qua socket thật: đỏ trên mã cũ. Đo 3 lần, `content-length` 200 MB và chunked: client đẩy đi khoảng 2,7 MB (gồm bộ đệm của hệ điều hành) thì kết nối đóng, vẫn nhận 405. GET và DELETE không body giữ kết nối |
| QC-G2 LOW: không test nào giữ `transfer-encoding` | Thêm ca chunked vào `api › method ghi trả 405 dù body…` | Bỏ `transfer-encoding` khỏi danh sách → đỏ (415) |
| QC-G3 LOW: năm của `at` kiểm trước khi đổi sang UTC | Đổi sang UTC rồi kiểm năm 0001–9999, lưu giá trị UTC | "9999-12-31T23:59:59-15:59", "0001-01-01T00:00:00+15:59" bị từ chối; "9999-12-31T23:59:59.9999999Z" lưu năm 9999, trước đó PostgreSQL làm tròn thành năm 10000 |
| QC-G4 LOW: câu hỏi U+0000 cho PO đặt sai chỗ | Sửa "Còn mở 3" ở report.md | — |

| Lệnh (sau merge) | Kết quả |
| --- | --- |
| `pnpm nx run-many -t lint typecheck build test -p @sires/audit --skip-nx-cache` | Thoát 0; 5 file, 81 đạt, 2 `todo` |
| `node scripts/development/check-tracks.mjs --base origin/develop` | Thoát 0: `audit, docs, repo` |
| `node scripts/docs/update-index.mjs --check`, `git diff --check` | Đạt |
| `node scripts/docs/add-license.mjs --check` | Thiếu 2 file `.pytest_cache` của `libs/py`, không thuộc ticket |
| `pnpm nx affected` | Không chạy lại |

Chưa đạt, như Lần 1: EC04, EC06 phần vào dead-letter (hai `it.todo`).

## Lần 4 — 09/12/2026

PO QC PR #188 yêu cầu 40001, 40P01 không trừ lượt giao. Bản sửa của platform nhận ra hai mã này qua `code` và `severity`, còn audit ném `Error` chỉ có SQLSTATE trong câu thông báo.
Merge `origin/develop` `c475651` (`8b00708`, chỉ tài liệu), mã ở `01f4394`.

| Việc | Đã sửa | Test và cách thử |
| --- | --- | --- |
| Tranh chấp bị đếm như lỗi handler | `audit-recorded.consumer.ts`: lỗi ném ra chép `code`, `severity` của lỗi PostgreSQL; không có câu lệnh, tham số, `cause` | `nhận › lỗi ghi database giữ code … và severity…` (40001, 40P01; trigger thử ném lỗi có `summary` trong thông báo và detail): đỏ trên mã cũ. Gắn lại `cause` → ca này và `không log payload (EC09…)` đỏ; bỏ `severity` → ca này đỏ |

Thử tạm với `libs/ts/platform/src/inbox` của `f5f1d3b1` (đã trả lại, không commit), quorum queue, `x-delivery-limit` 2, bốn lần ghi đầu bị 40001 hoặc 40P01:
mã mới `deferred` 4 lần rồi `applied`, lưu 1 dòng; mã cũ `failed` 3 lần, không lưu. Trên platform của `develop` hai mã này vẫn là `failed`, giao lại.

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx run-many -t lint typecheck build test -p @sires/audit --skip-nx-cache` | Thoát 0; 5 file, 83 đạt, 2 `todo` |
| `node scripts/development/check-tracks.mjs --base origin/develop`, `git diff --check` | Thoát 0: `audit, docs, repo` |
| `pnpm nx affected` | Không chạy lại |

Chưa đạt, như Lần 1: EC04, EC06 phần vào dead-letter (hai `it.todo`), chờ PR #188 vào `develop`.

## Lần 5 — 12/12/2026

Người chạy: sires-lead. Sau khi merge `origin/platform/event-consumer-dead-letter` `aa991787` (PR #188).

| Lệnh | Kết quả |
| --- | --- |
| `pnpm nx run @sires/platform:build --skip-nx-cache` | Đạt (dist cũ trong worktree làm test dead-letter lỗi trước khi build lại) |
| `npx vitest run src/events/events.spec.ts -t "dead-letter"` (apps/audit) | 2/2 đạt |
| `pnpm nx run-many -t lint,typecheck,test -p @sires/audit --skip-nx-cache` | Đạt; test 5 file, 85/85 |

| Edge case | Test | Kết quả |
| --- | --- | --- |
| EC04 | `events.spec.ts › thiếu actor vào dead-letter (EC04)` | Đạt: hai message vào dead-letter sau hơn một lần giao, không lưu, không dòng inbox |
| EC06 | `events.spec.ts › dữ liệu không khớp vỏ vào dead-letter (EC06)` | Đạt: message sai vào dead-letter, message tốt phía sau được lưu |

Chưa kiểm: queue thật của môi trường (PID-00057), consumer Python.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
