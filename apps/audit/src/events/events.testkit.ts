// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createServer, connect as connectSocket, type AddressInfo, type Socket } from 'node:net';
import { EVENTS_EXCHANGE, uuidv7, type AuditEvent, type EventEnvelope } from '@sires/platform';
import { startRabbitMq } from '@sires/testing';
import { connect } from 'amqplib';
import { ACCOUNT_A } from '../db/database.testkit';

/** RabbitMQ thử: mỗi ca một vhost, vì queue `audit.events` có tên cố định và tham số không đổi được sau khi khai. */
export async function startBroker() {
  const server = await startRabbitMq();
  let count = 0;
  return {
    async vhost(): Promise<string> {
      const name = `audit${++count}`;
      for (const args of [['add_vhost', name], ['set_permissions', '-p', name, 'guest', '.*', '.*', '.*']]) {
        const result = await server.container.exec(['rabbitmqctl', ...args]);
        if (result.exitCode !== 0) throw new Error(`rabbitmqctl ${args[0]}: ${result.output}`);
      }
      return `${server.amqpUrl}/${name}`;
    },
    stop: () => server.stop(),
  };
}

type Data = Partial<AuditEvent> & Record<string, unknown>;

/** Vỏ `audit.recorded` hợp lệ như emitAudit ghi; `data` và `envelope` ghi đè từng trường (undefined = bỏ trường). */
export function auditRecorded(data: Data = {}, envelope: Record<string, unknown> = {}): EventEnvelope {
  const id = data.id ?? uuidv7();
  const accountId = data.accountId ?? ACCOUNT_A;
  const at = data.at ?? new Date().toISOString();
  const actor = { type: 'researcher' as const, accountId };
  const event = {
    id, type: 'audit.recorded', schemaVersion: 1, producer: 'library', occurredAt: at, accountId,
    ...(data.projectId ? { projectId: data.projectId } : {}),
    aggregate: { type: 'audit_event', id, version: 1 },
    data: { id, accountId, actor, action: 'reference.approved', objectType: 'reference', objectId: uuidv7(), at, ...data },
    ...envelope,
  };
  return JSON.parse(JSON.stringify(event)) as EventEnvelope;
}

/** Đăng message lên `sires.events` và chờ broker xác nhận. */
export async function publisher(amqpUrl: string) {
  const connection = await connect(amqpUrl);
  const channel = await connection.createConfirmChannel();
  await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true, autoDelete: false });
  return {
    channel,
    async publish(event: { id?: unknown }, routingKey = 'audit.recorded') {
      channel.publish(EVENTS_EXCHANGE, routingKey, Buffer.from(JSON.stringify(event)), { messageId: String(event.id), persistent: true });
      await channel.waitForConfirms();
    },
    close: () => connection.close(),
  };
}

export async function until(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`hết ${timeoutMs} ms: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** Cổng chưa có ai nghe; `open()` mở nó và chuyển tiếp tới broker thật (broker "lên sau"). */
export async function lateBroker(amqpUrl: string) {
  const target = new URL(amqpUrl);
  const sockets = new Set<Socket>();
  const keep = (socket: Socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined).on('close', () => sockets.delete(socket));
    return socket;
  };
  const server = createServer((socket) => {
    const upstream = keep(connectSocket(Number(target.port), target.hostname));
    keep(socket).pipe(upstream).pipe(socket);
  });
  const listen = (port: number) => new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(port, '127.0.0.1', resolve);
  });
  const close = () => new Promise<void>((resolve) => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) server.close(() => resolve()); else resolve();
  });
  await listen(0);
  const { port } = server.address() as AddressInfo;
  await close();
  const url = new URL(amqpUrl);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  return { url: url.toString(), open: () => listen(port), close };
}
