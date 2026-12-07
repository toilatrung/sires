// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { type BeforeApplicationShutdown, Inject, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { HealthModule, OutboxRelay, type TenantDatabase } from '@sires/platform';
import { WORKSPACE_SERVICE, WorkspaceAuthModule } from './auth/service-auth';
import { loadMessagingConfig, type MessagingConfig } from './config/messaging.config';
import { DatabaseModule, SYSTEM_DB } from './db/database.module';
import { manifest } from './manifest';
import { ProjectsModule } from './projects/projects.module';
import { WorkflowReplicaModule } from './workflow-replica/workflow-replica.module';

const OUTBOX_RELAY = Symbol('workspace.outboxRelay');
const MESSAGING_CONFIG = Symbol('workspace.messagingConfig');

@Module({
  // Cấu hình database, RabbitMQ và khóa công khai service-auth đọc từ biến môi trường khi khởi động; thiếu thì không lên.
  imports: [
    HealthModule.forService(manifest),
    DatabaseModule,
    WorkspaceAuthModule.forRoot(),
    WorkflowReplicaModule,
    ProjectsModule.forRoot(),
  ],
  providers: [
    { provide: MESSAGING_CONFIG, useFactory: (): MessagingConfig => loadMessagingConfig() },
    {
      provide: OUTBOX_RELAY,
      inject: [SYSTEM_DB, MESSAGING_CONFIG],
      useFactory: (db: TenantDatabase, { amqpUrl }: MessagingConfig) => new OutboxRelay({ db, amqpUrl, service: WORKSPACE_SERVICE }),
    },
  ],
})
export class AppModule implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private relaying = false;

  constructor(@Inject(OUTBOX_RELAY) private readonly relay: OutboxRelay) {}

  onApplicationBootstrap(): void {
    this.relaying = true;
    this.relay.start();
  }

  /** Trước khi DatabaseModule đóng pool (onApplicationShutdown): relay còn phải trả lease. */
  async beforeApplicationShutdown(): Promise<void> {
    if (this.relaying) await this.relay.stop();
  }
}
