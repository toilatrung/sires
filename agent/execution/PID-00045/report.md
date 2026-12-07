# PID-00045 — Báo cáo thực thi

**Trạng thái:** Đang làm

- **Ticket:** [PID-00045](../../../docs/tickets/issues/PID-00045/index.html) · **Luồng:** `audit` · **Giai đoạn:** PH-02
- **Nhánh:** `audit/pid-00045-audit-events` (từ `origin/develop` `0ac99ed`) · **PR:** chưa mở
- **Cập nhật:** 07/12/2026

Lần chạy sau cập nhật trạng thái ở trên và thêm mục `Lần N — dd/mm/yyyy` ở cuối file, không ghi đè.

## 1. Tóm tắt

- Slice: S02, S03 xong; S01 xong trừ phần dead-letter của EC04, EC06 (chờ platform, mục 6); S04 dở; S05 chưa làm.
- Kiểm gần nhất (ở S03, `c3220ee`): `vitest run` của audit 73 đạt, 2 `todo`; lint, typecheck, build của audit đạt. Chưa chạy `nx affected`, `check-tracks`, self-QC.

## 2. Trạng thái công việc

| Slice | Mục tiêu | Trạng thái | File tạo / sửa |
| --- | --- | --- | --- |
| S01 | Nhận `audit.recorded` qua inbox, lưu chỉ ghi thêm; migration `provider`, `model` (DBQ-21, PC-09 B5) | Xong một phần: dead-letter của EC04, EC06 chưa đạt | `eec972b`: `apps/audit/src/events/`, `src/config/messaging.ts`, `src/db/schema.ts`, `migrations/0001_*`, `docs/database/ddl/audit.sql`, database 9.1 |
| S02 | `listProjectAuditEvents`, `listAccountAuditEvents`; không sửa xóa qua API | Xong | `432fbc2`: `audit-events.controller.ts`, `audit-events.service.ts`, `audit-events.query.ts` |
| S03 | Cơ chế `category`: gán khi đọc, lọc ở server | Xong, bảng thật rỗng | `c3220ee`: `audit-category.ts` |
| S04 | README, `values.yaml`, chạy và smoke cục bộ | Dở: README đã viết; chưa `helm template`, chưa smoke | `apps/audit/README.md`; `values.yaml` chưa đổi |
| S05 | Điền bảng action → category theo OQ-124 (H10) | Chưa làm | |

## 5. Yêu cầu thêm

Không có.

## 6. Cần PO và tài liệu đi kèm

- **Còn mở 1 — EC04, EC06 chưa đạt phần "vào dead-letter"** (nguyên nhân ở `libs/ts/platform`, ngoài luồng audit). Khi handler ném lỗi,
  `EventConsumer.process()` (`libs/ts/platform/src/inbox/consumer.ts`) gọi `nack(message, false, true)`. Đo 07/12/2026 trên RabbitMQ 4.4.1
  (image `rabbitmq:4-management`), quorum queue, `x-delivery-limit` = 2, mỗi cách 4 giây:

  | Cách trả message | Số lần giao | Vào dead-letter | Header |
  | --- | --- | --- | --- |
  | `nack(m, false, true)` | 75 | 0 | chỉ `x-acquired-count` |
  | `reject(m, true)` | 3 | 1 | `x-acquired-count`, `x-delivery-count` |

  Message lỗi vì vậy được giao lại không dừng. Chưa đo phiên bản RabbitMQ khác, chưa thử sửa `consumer.ts`, chưa kiểm consumer Python.
  Hai ca để `it.todo` trong `events.spec.ts`; phần không lưu, rollback, giao lại, log có test đạt. sires-lead chuyển anh T1xNTH quyết việc sửa platform.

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

- **Còn mở 2 — S05 thiếu tên `action`.** Trên `develop` `0ac99ed` không có lời gọi `emitAudit(` nào trong `apps/`. Tìm trong hồ sơ và hợp đồng
  thấy sáu `action`: `plan_version.approved`, `task.activated`, `reference.revoked` (thuộc APR-01, APR-02, APR-04 theo PRD 3.3, xếp theo `apr`);
  `evidence.cross_account_denied` của agent (khớp "hành động agent bị từ chối" → `agent_event`); `evidence.excluded`, `evidence.restored`
  (không khớp rõ mô tả nào, dự kiến để trống). Chưa thấy `action` cụ thể nào cho `decision` và `change`, trong khi S05 yêu cầu test mẫu mỗi nhóm.
- **Tài liệu còn lệch:** mô tả `provider`, `model` ở `orchestration.yaml` và `auditRecorded` ở `asyncapi.yaml` vẫn ghi chờ DBQ-21, dù đã đóng (PC-09 B5).

### Việc còn lại

1. S04: `helm template` (máy không cài `helm`); smoke với `pnpm local:up`, `local:migrate audit`, `local:services audit`. Volume `sires-local_postgres-data`
   đã có sẵn trên máy; `SIRES_LOCAL_PROJECT` cho phép chạy trên volume riêng.
2. S05: điền `auditCategoryTable`, test `category › bảng thật khớp OQ-124`.
3. `nx affected -t lint typecheck test build`, `check-tracks`, `implement.md`, `self-qc.md` (spec-converge-skill).

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).