# PID-00045 — Báo cáo thực thi

**Trạng thái:** Xong — chờ QC (PR xếp trên PR #188; còn mở 2, 3 chờ PO)

- **Ticket:** [PID-00045](../../../docs/tickets/issues/PID-00045/index.html) · **Luồng:** `audit` · **Giai đoạn:** PH-02
- **Nhánh:** `audit/pid-00045-audit-events` (từ `origin/develop` `0ac99ed`, đã merge `bfa1720`, `origin/platform/event-consumer-dead-letter` `aa991787`) · **PR:** chưa mở
- **Cập nhật:** 12/12/2026 (Lần 4)
- **Triển khai:** [implement.md](implement.md) · **Self-QC:** [self-qc.md](self-qc.md)

Lần chạy sau cập nhật trạng thái ở trên và thêm mục `Lần N — dd/mm/yyyy` ở cuối file, không ghi đè.

## 1. Tóm tắt

- Slice: S01, S02, S03, S04 xong. S05 xong với các `action` đã có tên ở nguồn.
- AC: 8/8 đạt, kiểm cục bộ với sự kiện do test đăng. Edge case: 26/26 đã giải quyết; EC04, EC06 đạt phần dead-letter sau PR #188 (Lần 4).
- Yêu cầu thêm: 0.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái | File tạo / sửa |
| --- | --- | --- | --- |
| S01 | Nhận `audit.recorded` qua inbox, lưu chỉ ghi thêm; migration `provider`, `model` (DBQ-21, PC-09 B5) | Xong (dead-letter của EC04, EC06 đạt ở Lần 4, `f7aedced`) | `eec972b`: `apps/audit/src/events/`, `src/config/messaging.ts`, `src/db/schema.ts`, `migrations/0001_*`, `docs/database/ddl/audit.sql`, database 9.1 |
| S02 | `listProjectAuditEvents`, `listAccountAuditEvents`; không sửa xóa qua API | Xong | `432fbc2`: `audit-events.controller.ts`, `audit-events.service.ts`, `audit-events.query.ts` |
| S03 | Cơ chế `category`: gán khi đọc, lọc ở server | Xong; bảng thật điền ở S05 | `c3220ee`: `audit-category.ts` |
| S04 | README, `values.yaml`, chạy và smoke cục bộ | Xong: `helm template` và smoke đạt; `values.yaml` không cần đổi | `bc1bf72`: `apps/audit/README.md` |
| S05 | Điền bảng action → category theo OQ-124 (H10) | Xong phần có tên `action` ở nguồn; `decision`, `change` chưa có mục (mục 6) | `e63f8bb`: `audit-category.ts` |

## 3. Kết quả

- Queue `audit.events` nhận `audit.recorded`; `GET /projects/{projectId}/audit-events` và `GET /me/audit-events` trả, lọc, phân trang; migration `0001` thêm `provider`, `model`.
- Smoke cục bộ: sự kiện đăng thử hiện ở `/me/audit-events` sau 371 ms. Lệnh và kết quả: [self-qc.md](self-qc.md) mục 1.
- `nx affected` thoát 1 vì một ca của `@sires/web` trên Node 22; nhánh không đổi web.

## 4. Việc còn lại

- Khi có tên `action` cho `decision`, `change`: thêm mục vào `audit-category.ts`.

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- **Còn mở 1 — đã giải quyết ở PR #188 (Lần 4).** EC04, EC06 chưa đạt phần "vào dead-letter" (nguyên nhân ở `libs/ts/platform`, ngoài luồng audit). Khi handler ném lỗi,
  `EventConsumer.process()` (`libs/ts/platform/src/inbox/consumer.ts`) gọi `nack(message, false, true)`. Đo 07/12/2026 trên RabbitMQ 4.4.1
  (image `rabbitmq:4-management`), quorum queue, `x-delivery-limit` = 2, mỗi cách 4 giây:

  | Cách trả message | Số lần giao | Vào dead-letter | Header |
  | --- | --- | --- | --- |
  | `nack(m, false, true)` | 75 | 0 | chỉ `x-acquired-count` |
  | `reject(m, true)` | 3 | 1 | `x-acquired-count`, `x-delivery-count` |

  Message lỗi vì vậy được giao lại không dừng. Chưa đo phiên bản RabbitMQ khác, chưa thử sửa `consumer.ts`, chưa kiểm consumer Python.
  Hai ca để `it.todo` trong `events.spec.ts`; phần không lưu, rollback, giao lại, log có test đạt. Theo sires-lead, anh T1xNTH đã duyệt sửa platform ở PR riêng (nhánh `platform/event-consumer-dead-letter`).

  Đoạn mã đã đo (lưu ngoài repo, chạy bằng `node`, cần Docker và `@sires/testing` đã build):

```js
const { createRequire } = require('module');
const r = createRequire('<gốc repo>/apps/audit/package.json');
const { startRabbitMq } = r('@sires/testing'); const { connect } = r('amqplib');
(async () => {
  const s = await startRabbitMq();
  try {
    console.log((await s.container.exec(['rabbitmqctl','version'])).output.trim());
    const c = await connect(s.amqpUrl); const ch = await c.createConfirmChannel();
    await ch.assertExchange('dlx','fanout'); await ch.assertQueue('dead'); await ch.bindQueue('dead','dlx','');
    for (const [name, mode] of [['q-nack','nack'],['q-reject','reject']]) {
      await ch.assertQueue(name,{durable:true,arguments:{'x-queue-type':'quorum','x-dead-letter-exchange':'dlx','x-delivery-limit':2}});
      let n=0; const heads=[];
      const {consumerTag} = await ch.consume(name, m => { if(!m) return; n++; if (heads.length<5) heads.push({re:m.fields.redelivered,h:m.properties.headers}); setTimeout(()=> mode==='nack'?ch.nack(m,false,true):ch.reject(m,true),50); });
      ch.sendToQueue(name, Buffer.from('x')); await ch.waitForConfirms();
      await new Promise(x=>setTimeout(x,4000));
      console.log(name,'deliveries',n,'dead',(await ch.checkQueue('dead')).messageCount,JSON.stringify(heads));
      await ch.cancel(consumerTag);
    }
    await c.close();
  } finally { await s.stop(); }
})().catch(e=>{console.error(e);process.exit(1)});
```

  Số đo của QC (sires-w2, queue không có DLX): 10 message lỗi chiếm hết prefetch; sau 8 giây message hợp lệ đăng sau vẫn chưa được lưu, đã có
  7.678 lần xử lý lỗi. Vì vậy mức là HIGH: mười sự kiện sai đủ làm audit ngừng nhận sự kiện đúng.
  Đổi sang `reject` chỉ hết nghẽn khi queue có giới hạn giao lại. Queue classic không có giới hạn (mặc định cục bộ, `RABBITMQ_QUEUE_ARGUMENTS` trống) vẫn
  giao lại mãi: đo 07/12/2026, `reject` 189 lần trong 4 giây. Môi trường chạy thật cần quorum queue kèm dead-letter (PID-00057).

- **Còn mở 2 — S05 thiếu tên `action`.** Trên `develop` `0ac99ed` không có lời gọi `emitAudit(` nào trong `apps/`. Tìm trong hồ sơ và hợp đồng
  thấy sáu `action`: `plan_version.approved`, `task.activated`, `reference.revoked` (thuộc APR-01, APR-02, APR-04 theo PRD 3.3, xếp theo `apr`);
  `evidence.cross_account_denied` của agent (khớp "hành động agent bị từ chối" → `agent_event`); `evidence.excluded`, `evidence.restored`
  (không khớp rõ mô tả nào, để trống `category`). Chưa thấy `action` cụ thể nào cho `decision` và `change`, trong khi S05 yêu cầu test mẫu mỗi nhóm:
  bảng thật để trống hai nhóm này, cơ chế kiểm bằng bảng thử. Cần PO cho biết ai bổ sung bảng khi service nguồn đặt tên `action`.
- **Còn mở 3 — U+0000 trong `summary`.** `app.outbox.payload` là jsonb và PostgreSQL không nhận ký tự này (22P05, QC sires-w1): `emitAudit` lỗi ngay ở service nguồn
  và hủy cả giao dịch nghiệp vụ, sự kiện không tới audit. Câu hỏi cho PO: `emitAudit` (platform) có nên bỏ ký tự này khỏi `summary` không? Audit vẫn từ chối nếu nhận được.
- **Tài liệu còn lệch (đã sửa ở PR #204, 13/12/2026):** mô tả `provider`, `model` ở `orchestration.yaml` và `auditRecorded` ở `asyncapi.yaml` vẫn ghi chờ DBQ-21, dù đã đóng (PC-09 B5).

## Lần 2 — 08/12/2026

- Sửa 4 LOW của QC sires-w2 (`9c84287`): từ chối ở schema giá trị PostgreSQL không lưu được; method ghi trả 405 với mọi body; test riêng cho hai lớp cách ly và cho việc dừng consumer. Chi tiết: [self-qc.md](self-qc.md) Lần 2.
- Thêm vào mục 6: số đo nghẽn của QC, Còn mở 3.
- Trạng thái không đổi: bị chặn ở dead-letter của EC04, EC06.

## Lần 3 — 08/12/2026

- Sửa 4 LOW của QC sires-w1 (`1111ac8`): method ghi có body thì đóng kết nối sau 405; thêm ca chunked; `at` kiểm năm sau khi đổi sang UTC; viết lại Còn mở 3. Chi tiết: [self-qc.md](self-qc.md) Lần 3.
- Merge `origin/develop` `bfa1720`, không xung đột.
- Trạng thái không đổi: bị chặn ở dead-letter của EC04, EC06.

## Lần 4 — 12/12/2026

- Còn mở 1 đã giải quyết ở PR #188 (`platform/event-consumer-dead-letter`, QC độc lập Lần 6 của congminh1705 đạt 10/12/2026): lỗi handler trả bằng `reject`, được quorum queue tính vào `x-delivery-limit`.
- Merge `origin/platform/event-consumer-dead-letter` `aa991787` (gồm `develop`), không xung đột. PR của PID này xếp trên PR #188: merge PR #188 trước.
- Thay hai `it.todo` bằng test thật: `events.spec.ts › thiếu actor vào dead-letter (EC04)`, `› dữ liệu không khớp vỏ vào dead-letter (EC06)` (quorum, `x-delivery-limit` 2, DLX; message tốt phía sau vẫn được lưu).
- README bỏ đoạn "Còn mở", ghi điều kiện quorum queue kèm dead-letter (PID-00057).
- `@sires/audit` lint, typecheck, test: 5 file, 85/85 đạt. Chi tiết: [self-qc.md](self-qc.md) Lần 5.
- Slice S01 xong; EC04, EC06 đạt. Còn mở 2, 3 và "Tài liệu còn lệch" ở mục 6 vẫn chờ PO.
- QC độc lập của sires-w4 tại `f7aedced`: đạt, 0 CRITICAL, 0 HIGH, 0 MEDIUM, 2 LOW, đã sửa: EC06 kiểm message được giao hơn một lần và mọi lần là lỗi handler (đột biến `nack` không requeue làm EC06 vẫn xanh); phần đầu báo cáo cập nhật theo Lần 4.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).