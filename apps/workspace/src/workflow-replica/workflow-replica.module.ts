// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { type BeforeApplicationShutdown, Global, Inject, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { EventConsumer, type TenantDatabase } from '@sires/platform';
import { WORKSPACE_SERVICE } from '../auth/service-auth';
import { loadMessagingConfig } from '../config/messaging.config';
import { SYSTEM_DB } from '../db/database.module';
import { ACTIVE_WORKFLOWS } from '../projects/active-workflows';
import { replicaActiveWorkflows, workflowCreatedHandler, workflowStatusHandler } from './workflow-replica';

const EVENT_CONSUMER = Symbol('workspace.eventConsumer');

/**
 * Consumer sự kiện của workspace (queue `workspace.events`) và cổng ACTIVE_WORKFLOWS cho module project. Service chỉ có một
 * consumer: PID sau thêm handler vào đây, không mở consumer thứ hai.
 */
@Global()
@Module({
  providers: [
    {
      provide: EVENT_CONSUMER,
      inject: [SYSTEM_DB],
      useFactory: (db: TenantDatabase) =>
        new EventConsumer({
          service: WORKSPACE_SERVICE, db, amqpUrl: loadMessagingConfig().amqpUrl, handlers: [workflowCreatedHandler, workflowStatusHandler],
        }),
    },
    { provide: ACTIVE_WORKFLOWS, useValue: replicaActiveWorkflows },
  ],
  exports: [ACTIVE_WORKFLOWS],
})
export class WorkflowReplicaModule implements OnApplicationBootstrap, BeforeApplicationShutdown {
  constructor(@Inject(EVENT_CONSUMER) private readonly consumer: EventConsumer) {}

  /** Broker chưa có thì consumer tự thử lại; service vẫn khởi động. */
  async onApplicationBootstrap(): Promise<void> {
    await this.consumer.start();
  }

  /** Trước khi DatabaseModule đóng pool: message đang xử lý còn phải commit. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.consumer.stop();
  }
}
