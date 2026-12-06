// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable, type BeforeApplicationShutdown, type OnApplicationBootstrap } from '@nestjs/common';
import { applyReplica, EventConsumer, OutboxRelay, type EventHandler, type TenantDatabase } from '@sires/platform';
import { SYSTEM_DB } from '../db/database.module';

export const projectLifecycleHandler: EventHandler = {
  routingKeys: ['project.lifecycle_changed.*'],
  async handle(event, tx) {
    const { change, status, purgeAfter } = event.data;
    if (
      event.type !== 'project.lifecycle_changed' ||
      event.producer !== 'workspace' ||
      !['created', 'archived', 'unarchived', 'deleted', 'restored'].includes(String(change)) ||
      (status !== 'Active' && status !== 'Archived')
    ) {
      throw new Error('Invalid project lifecycle event');
    }
    await applyReplica(tx, {
      table: 'project_state',
      key: { project_id: event.aggregate.id },
      values: {
        account_id: event.accountId,
        status,
        purge_after: purgeAfter ?? null,
        ...(change === 'deleted'
          ? { deleted_at: event.occurredAt }
          : change === 'restored'
            ? { deleted_at: null }
            : {}),
        synced_at: new Date(),
      },
      version: event.aggregate.version,
    });
  },
};

@Injectable()
export class ManuscriptMessaging implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly consumer: EventConsumer;
  private readonly relay: OutboxRelay;

  constructor(@Inject(SYSTEM_DB) db: TenantDatabase) {
    const amqpUrl = process.env.RABBITMQ_URL?.trim();
    if (!amqpUrl) throw new Error('manuscript: thiếu biến môi trường RABBITMQ_URL');
    const options = { db, amqpUrl, service: 'manuscript' };
    this.consumer = new EventConsumer({ ...options, handlers: [projectLifecycleHandler] });
    this.relay = new OutboxRelay(options);
  }

  onApplicationBootstrap(): void {
    void this.consumer.start();
    this.relay.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await Promise.all([this.consumer.stop(), this.relay.stop()]);
  }
}
