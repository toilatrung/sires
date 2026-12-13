// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import {
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type TextMapGetter,
} from '@opentelemetry/api';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect, type Channel, type ChannelModel, type ConsumeMessage, type SocketOptions } from 'amqplib';
import { sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { runWithLogContext } from '../logging/context';
import { createLogger } from '../logging/logger';
import { eventEnvelopeSchema, topicMatches, type EventEnvelope } from '../outbox/envelope';
import { EVENTS_EXCHANGE } from '../outbox/outbox';
import type { TenantDatabase, TenantTransaction } from '../tenancy/transaction';
import { isTransient, OutageWait, type InboxStep } from './transient';

// Shared event consumer with an idempotent inbox (PID-00002 S02, database 9.3, H1): one queue `<service>.events`
// bound to the routing keys of the registered handlers; each message runs in one `_system` transaction that first
// inserts (consumer, event_id) into app.inbox — already there means a duplicate and the handlers do not run — then
// runs the handlers; ack after commit, after rollback the message goes back to the queue (EC07), in one of two ways.
// An error of the handler or of the message: reject, at once. A quorum queue counts it towards `x-delivery-limit`, so a message that
// always fails ends in the dead-letter. An outage of the infrastructure or a conflict between transactions (40001,
// 40P01; ./transient): wait, then nack, which is not counted (both measured on RabbitMQ 4.4.1), so good messages outlive
// it. Losing the AMQP connection with the message unacked is also counted, by the broker. A message that is not an
// EventEnvelope is nacked without requeue, to the dead-letter of the queue (EC08). The inbox does not compare versions:
// replica tables do, through applyReplica (H1).
//
// Recovery (architecture 11.6: work waits in the queue until the broker is back): once started, failing the first
// connection or losing the connection, the channel or the consumer (broker restart, failover, network, queue deleted)
// is logged and followed by reconnect attempts with exponential backoff until one succeeds or stop() is called; each attempt declares the
// exchange, queue, bindings and prefetch again. Messages unacked on the lost channel come back from the broker and
// the inbox drops the ones already applied.
//
// Tracing (architecture 11.4, NFR-OBS-004): each message runs in a CONSUMER span `consume <routing key>` whose parent
// is the W3C `traceparent` header set by the relay, so events and Audit Events written by handlers, and their logs,
// stay on the trace of the request that caused them.

export interface EventHandler {
  /** Routing-key patterns bound on `sires.events` (`task.activated`, `workflow.status_changed.*`, `reference.#`). */
  routingKeys: readonly string[];
  /**
   * Applies the event in the inbox transaction; throw to roll back and get the message again, up to the limit of the
   * queue. An error thrown in place of one of PostgreSQL keeps it as `cause`, or copies its `code`, `severity` and
   * `where` when the query and its parameters must not reach the log: without the first two a
   * conflict (40001, 40P01) is counted; without `where` a wrong row_version is taken for one and never ends.
   */
  handle(event: EventEnvelope, tx: TenantTransaction, delivery: EventDelivery): Promise<void>;
}

export interface EventDelivery {
  routingKey: string;
  redelivered: boolean;
}

export interface EventConsumerOptions {
  /** Service name: the queue is `<service>.events` and the inbox `consumer` is the service. */
  service: string;
  /** Drizzle database connected with the service's `_system` role. */
  db: TenantDatabase;
  amqpUrl: string;
  handlers: readonly EventHandler[];
  /**
   * Arguments of the queue (`x-queue-type: quorum`, `x-dead-letter-exchange`, `x-delivery-limit`…), from the
   * service configuration: the topology of each environment is set by PID-00057. Must match an existing queue.
   *
   * A quorum queue must declare `x-dead-letter-exchange`, with a queue bound to it: when the deliveries run out
   * (`x-delivery-limit`; without it RabbitMQ 4.4.1 stopped after 21), a failing message goes there, and is lost if there
   * is none. An outage of the database and a conflict (40001, 40P01) do not use up the limit; an error of the
   * handler, redelivered without a delay, and a lost AMQP connection do, so do not set it very low. A classic queue has no limit: a message that always fails
   * is redelivered forever and holds a prefetch slot.
   */
  queueArguments?: Record<string, unknown>;
  /** Messages processed at once; default 10. */
  prefetch?: number;
  /** Wait before the first reconnect attempt after the connection is lost, doubled at each failed attempt; default 1 s. */
  reconnectDelayMs?: number;
  /** Longest wait between two reconnect attempts; default 30 s. */
  reconnectMaxDelayMs?: number;
  logger?: Pick<Logger, 'info' | 'warn' | 'error'>;
  /**
   * Called after each message is acked, rejected or nacked, e.g. for metrics. May be async (a `void` return type still accepts it):
   * the consumer does not wait for it, and an error it throws or a promise it rejects is logged as `warn`, never an
   * unhandled rejection.
   */
  onOutcome?: (outcome: ConsumeOutcome, messageId: string | undefined) => void;
}

/** `failed`: error of the handler; `deferred`: outage or conflict between transactions, returned after a wait, not counted. */
export type ConsumeOutcome = 'applied' | 'duplicate' | 'unhandled' | 'rejected' | 'failed' | 'deferred';

/** One connection, its channel and its consumer; replaced as a whole when any of them is lost. */
interface Link {
  connection: ChannelModel;
  channel?: Channel;
  consumerTag?: string;
  lost: boolean;
  error?: unknown;
}

/** Longest wait for the TCP connection and AMQP handshake of one attempt. */
const CONNECT_TIMEOUT_MS = 10_000;

/** AMQP headers as a W3C carrier: names in lower case, string or byte values. */
const headerGetter: TextMapGetter<Record<string, unknown>> = {
  keys: (carrier) => Object.keys(carrier),
  get: (carrier, key) => {
    const name = Object.keys(carrier).find((candidate) => candidate.toLowerCase() === key);
    const value = name === undefined ? undefined : carrier[name];
    if (typeof value === 'string') return value;
    return Buffer.isBuffer(value) ? value.toString('utf8') : undefined;
  },
};

export class EventConsumer {
  readonly queue: string;
  private readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  private readonly reconnectDelayMs: number;
  private readonly reconnectMaxDelayMs: number;
  private readonly inFlight = new Set<Promise<ConsumeOutcome>>();
  /** True between start() and stop(): a lost link is replaced. */
  private running = false;
  private link?: Link;
  private opening?: Promise<void>;
  /** Cancels the connection attempt in progress: closes its socket (PC-05 P25). */
  private cancelOpening?: AbortController;
  /** The stop() in progress; a start() waits for it (PC-05 P36). */
  private stopping?: Promise<void>;
  /** Number of stop() calls: a start() that waited for a stop() gives way to a later stop(). */
  private stopCalls = 0;
  private reconnectTimer?: NodeJS.Timeout;
  private failedAttempts = 0;
  private readonly outage = new OutageWait();
  /** Ends the waits of the messages held during an outage; a new one at each start(). */
  private holding = new AbortController();

  constructor(private readonly options: EventConsumerOptions) {
    if (options.handlers.length === 0) throw new TypeError('EventConsumer: at least one handler');
    this.queue = `${options.service}.events`;
    this.logger = options.logger ?? createLogger({ service: options.service });
    this.reconnectDelayMs = options.reconnectDelayMs ?? 1_000;
    this.reconnectMaxDelayMs = Math.max(this.reconnectDelayMs, options.reconnectMaxDelayMs ?? 30_000);
  }

  /** Routing-key patterns bound to the queue. */
  get routingKeys(): string[] {
    return [...new Set(this.options.handlers.flatMap((handler) => handler.routingKeys))];
  }

  /** True while the consumer is registered on a live channel; false while reconnecting or stopped (for health). */
  get isConsuming(): boolean {
    return this.link !== undefined;
  }

  /**
   * Declares the exchange, the queue and its bindings, then consumes with manual ack. Never blocks the start of the
   * service on the broker (PO, QC PID-00002 G5): when this first attempt fails, it is logged and retried with the same
   * backoff as a lost connection, and `start()` resolves with {@link isConsuming} false; {@link stop} cancels the
   * pending attempt. Called while a {@link stop} is still running (not awaited), waits for it to end before opening
   * again (PC-05 P36); a stop() called after this start() wins.
   */
  async start(): Promise<void> {
    const stopCalls = this.stopCalls;
    while (this.stopping) await this.stopping;
    if (this.stopCalls !== stopCalls) return;
    if (this.running) {
      await this.opening?.catch(() => undefined);
      return;
    }
    this.running = true;
    this.holding = new AbortController();
    this.failedAttempts = 0;
    try {
      await this.open();
    } catch (error) {
      if (!this.running) return;
      this.logger.warn({ queue: this.queue, err: error }, 'consumer: kết nối AMQP lần đầu chưa được, sẽ thử lại');
      this.scheduleReconnect();
    }
  }

  /**
   * Stops consuming and reconnecting, waits for the messages in flight, closes the connection. A connection attempt
   * in progress is cancelled, its socket closed, without waiting for CONNECT_TIMEOUT_MS (PC-05 P25).
   */
  stop(): Promise<void> {
    this.stopCalls += 1;
    this.running = false;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    // Only an attempt not yet the current link: a live link is closed below, after its messages in flight.
    if (!this.link) this.cancelOpening?.abort();
    this.stopping ??= this.shutdown().finally(() => {
      this.stopping = undefined;
    });
    return this.stopping;
  }

  private async shutdown(): Promise<void> {
    await this.opening?.catch(() => undefined);
    const link = this.link;
    this.link = undefined;
    if (link?.channel && link.consumerTag) await link.channel.cancel(link.consumerTag).catch(() => undefined);
    // After the cancel, so that the messages returned now do not come back to this consumer.
    this.holding.abort();
    await Promise.allSettled([...this.inFlight]);
    await link?.connection.close().catch(() => undefined);
  }

  /** One connection attempt; the link becomes current only once its consumer is registered and still alive. */
  private async open(): Promise<void> {
    const cancel = new AbortController();
    const opening = this.connectAndConsume(cancel.signal);
    this.opening = opening;
    this.cancelOpening = cancel;
    try {
      await opening;
    } finally {
      if (this.opening === opening) {
        this.opening = undefined;
        this.cancelOpening = undefined;
      }
    }
  }

  private async connectAndConsume(signal: AbortSignal): Promise<void> {
    // The timeout bounds the TCP and AMQP opening only, so an attempt on a dead network fails and is retried. The
    // signal goes to the socket (amqplib passes its options to net/tls.connect): aborting it destroys the socket.
    const socketOptions: SocketOptions & { signal: AbortSignal } = { timeout: CONNECT_TIMEOUT_MS, signal };
    const connection = await connect(this.options.amqpUrl, socketOptions);
    const link: Link = { connection, lost: false };
    // 'error' comes before 'close': keep it for the log of the loss (an unhandled 'error' would crash the process).
    connection.on('error', (error: unknown) => {
      link.error = error;
    });
    connection.on('close', (error?: unknown) => this.lose(link, 'kết nối AMQP đóng', error));
    try {
      const channel = await connection.createChannel();
      link.channel = channel;
      channel.on('error', (error: unknown) => {
        link.error = error;
      });
      channel.on('close', () => this.lose(link, 'kênh AMQP đóng'));
      await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true, autoDelete: false });
      await channel.assertQueue(this.queue, { durable: true, arguments: this.options.queueArguments });
      for (const pattern of this.routingKeys) await channel.bindQueue(this.queue, EVENTS_EXCHANGE, pattern);
      await channel.prefetch(this.options.prefetch ?? 10);
      if (!this.running) {
        await connection.close().catch(() => undefined);
        return;
      }
      const { consumerTag } = await channel.consume(this.queue, (message) => {
        // null: the broker cancelled the consumer (queue deleted, failover).
        if (!message) return this.lose(link, 'broker hủy consumer');
        const work = this.process(channel, message);
        this.inFlight.add(work);
        void work.finally(() => this.inFlight.delete(work));
      });
      link.consumerTag = consumerTag;
      if (link.lost) throw link.error instanceof Error ? link.error : new Error('consumer: AMQP đóng trong lúc khai báo');
      this.link = link;
    } catch (error) {
      link.lost = true;
      await connection.close().catch(() => undefined);
      throw error;
    }
  }

  /** Marks a link lost; when it was the current one, closes it and schedules the reconnect. */
  private lose(link: Link, reason: string, error?: unknown): void {
    if (link.lost) return;
    link.lost = true;
    if (this.link !== link) return;
    this.link = undefined;
    void link.connection.close().catch(() => undefined);
    if (!this.running) return;
    this.logger.warn({ queue: this.queue, reason, err: error ?? link.error }, 'consumer: mất kết nối AMQP, sẽ kết nối lại');
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (!this.running || this.reconnectTimer) return;
    const base = Math.min(this.reconnectMaxDelayMs, this.reconnectDelayMs * 2 ** this.failedAttempts);
    // ±20 % so that the pods of a service do not reconnect in step after a broker restart.
    const delay = Math.min(this.reconnectMaxDelayMs, Math.round(base * (0.8 + Math.random() * 0.4)));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.reconnect();
    }, delay);
  }

  private async reconnect(): Promise<void> {
    if (!this.running) return;
    try {
      await this.open();
    } catch (error) {
      this.failedAttempts += 1;
      if (!this.running) return;
      this.logger.warn({ queue: this.queue, attempt: this.failedAttempts, err: error }, 'consumer: kết nối lại AMQP chưa được, thử lại');
      this.scheduleReconnect();
      return;
    }
    if (!this.link) return;
    this.logger.info({ queue: this.queue, failed_attempts: this.failedAttempts }, 'consumer: đã kết nối lại AMQP, consume tiếp');
    this.failedAttempts = 0;
  }

  private async process(channel: Channel, message: ConsumeMessage): Promise<ConsumeOutcome> {
    const outcome = await this.handle(message);
    // Held, the message keeps its prefetch slot: the others would fail too. stop() ends the wait.
    if (outcome === 'deferred') await sleep(this.outage.next(), undefined, { signal: this.holding.signal }).catch(() => undefined);
    else if (outcome !== 'unhandled' && outcome !== 'rejected') this.outage.end();
    try {
      if (outcome === 'deferred') channel.nack(message, false, true);
      else if (outcome === 'failed') channel.reject(message, true);
      else if (outcome === 'rejected') channel.nack(message, false, false);
      else channel.ack(message);
    } catch (error) {
      // Channel closed meanwhile: the broker gives the message again and the inbox drops it if it was applied.
      this.logger.warn({ message_id: messageId(message), err: error }, 'consumer: không ack được message');
    }
    const onOutcomeFailed = (error: unknown) =>
      this.logger.warn({ message_id: messageId(message), err: error }, 'consumer: onOutcome lỗi');
    try {
      const result: unknown = this.options.onOutcome?.(outcome, messageId(message));
      // A failing callback (metrics) must not become an unhandled rejection that stops the process: a sync throw
      // (QC Lần 2 G4) and a rejected promise (QC Lần 3 G6) are both logged. The consumer does not await it.
      if (isPromiseLike(result)) Promise.resolve(result).catch(onOutcomeFailed);
    } catch (error) {
      onOutcomeFailed(error);
    }
    return outcome;
  }

  /**
   * Validates, deduplicates and applies one message in a CONSUMER span continuing its `traceparent` header; never
   * throws.
   */
  async handle(message: ConsumeMessage): Promise<ConsumeOutcome> {
    const routingKey = message.fields.routingKey;
    const id = messageId(message);
    const parent = propagation.extract(ROOT_CONTEXT, message.properties.headers ?? {}, headerGetter);
    const attributes = {
      'messaging.system': 'rabbitmq',
      'messaging.operation.type': 'process',
      'messaging.destination.name': message.fields.exchange,
      'messaging.rabbitmq.destination.routing_key': routingKey,
      ...(id ? { 'messaging.message.id': id } : {}),
    };
    // Looked up per message: a tracer taken at load time would keep a provider replaced since (tests, restarts).
    const tracer = trace.getTracer('@sires/platform');
    return tracer.startActiveSpan(`consume ${routingKey}`, { kind: SpanKind.CONSUMER, attributes }, parent, async (span) => {
      try {
        const outcome = await this.apply(message, id, routingKey);
        span.setAttribute('sires.consume.outcome', outcome);
        if (outcome === 'failed' || outcome === 'deferred' || outcome === 'rejected') span.setStatus({ code: SpanStatusCode.ERROR });
        return outcome;
      } finally {
        span.end();
      }
    });
  }

  private async apply(message: ConsumeMessage, id: string | undefined, routingKey: string): Promise<ConsumeOutcome> {
    const event = parseEnvelope(message.content);
    if (!event) {
      // Never the payload (NFR-OBS-002): it may hold user data.
      this.logger.warn({ message_id: id, routing_key: routingKey }, 'consumer: message không đúng vỏ sự kiện, chuyển dead-letter');
      return 'rejected';
    }
    const handlers = this.options.handlers.filter((handler) => handler.routingKeys.some((pattern) => topicMatches(pattern, routingKey)));
    if (handlers.length === 0) return 'unhandled';

    return runWithLogContext({ accountId: event.accountId, ...(event.projectId ? { projectId: event.projectId } : {}) }, async () => {
      let step: InboxStep = { at: 'inbox' };
      try {
        return await this.options.db.transaction(async (tx) => {
          const inserted = await tx.execute(sql`
            INSERT INTO app.inbox (consumer, event_id, account_id, routing_key)
            VALUES (${this.options.service}, ${event.id}, ${event.accountId}, ${routingKey})
            ON CONFLICT (consumer, event_id) DO NOTHING
            RETURNING event_id`);
          if (inserted.rows.length === 0) return 'duplicate' as const;
          const delivery = { routingKey, redelivered: message.fields.redelivered };
          step = { at: 'handler' };
          try {
            for (const handler of handlers) await handler.handle(event, tx, delivery);
          } catch (error) {
            step = { at: 'handler', failure: { error } };
            throw error;
          }
          step = { at: 'commit' };
          return 'applied' as const;
        });
      } catch (error) {
        if (isTransient(error, step)) {
          this.logger.warn({ message_id: event.id, routing_key: routingKey, err: error }, 'consumer: hạ tầng gián đoạn hoặc giao dịch tranh chấp, chờ rồi giao lại');
          return 'deferred';
        }
        this.logger.error({ message_id: event.id, routing_key: routingKey, err: error }, 'consumer: xử lý sự kiện lỗi, giao lại');
        return 'failed';
      }
    });
  }
}

function messageId(message: ConsumeMessage): string | undefined {
  const header = message.properties.headers?.['message_id'];
  return (message.properties.messageId as string | undefined) ?? (typeof header === 'string' ? header : undefined);
}

function parseEnvelope(content: Buffer): EventEnvelope | undefined {
  let value: unknown;
  try {
    value = JSON.parse(content.toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = eventEnvelopeSchema.safeParse(value);
  return parsed.success ? (parsed.data as EventEnvelope) : undefined;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as PromiseLike<unknown>).then === 'function';
}
