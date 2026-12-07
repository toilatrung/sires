// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { EventConsumer, OutboxRelay, ServiceTokenClient, type TenantDatabase } from '@sires/platform';
import { HttpKnowledgeClient } from '../clients/knowledge.client';
import { HttpLibraryClient } from '../clients/library.client';
import { APP_DB, SYSTEM_DB } from '../db/database.module';
import { EvidenceBatch } from './evidence.batch';
import { EvidenceContext } from './evidence.context';
import { EvidenceBatchController, EvidenceController } from './evidence.controller';
import { EvidenceService } from './evidence.service';
import { researchReplicaHandler } from './replica.consumers';

@Injectable()
class EvidenceMessaging implements OnModuleInit, OnModuleDestroy {
  private consumer?: EventConsumer;
  private relay?: OutboxRelay;

  constructor(@Inject(SYSTEM_DB) private readonly db: TenantDatabase) {}

  onModuleInit() {
    const amqpUrl = process.env.RABBITMQ_URL;
    if (!amqpUrl) return;
    const options = { db: this.db, amqpUrl, service: 'research' };
    this.consumer = new EventConsumer({ ...options, handlers: [researchReplicaHandler] });
    this.relay = new OutboxRelay(options);
    void this.consumer.start();
    this.relay.start();
  }

  async onModuleDestroy() {
    await Promise.all([this.consumer?.stop(), this.relay?.stop()]);
  }
}

function dependencyTimeout(): number {
  const timeout = Number(process.env.RESEARCH_DEPENDENCY_TIMEOUT_MS ?? 5000);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2_147_483_647) {
    throw new Error('Invalid RESEARCH_DEPENDENCY_TIMEOUT_MS');
  }
  return timeout;
}

@Module({
  controllers: [EvidenceController, EvidenceBatchController],
  providers: [
    EvidenceMessaging,
    {
      provide: HttpKnowledgeClient,
      inject: [ServiceTokenClient],
      useFactory: (token: ServiceTokenClient) => new HttpKnowledgeClient(
        token, process.env.KNOWLEDGE_BASE_URL ?? 'http://127.0.0.1:8102', dependencyTimeout(),
      ),
    },
    {
      provide: HttpLibraryClient,
      inject: [ServiceTokenClient],
      useFactory: (token: ServiceTokenClient) => new HttpLibraryClient(
        token, process.env.LIBRARY_BASE_URL ?? 'http://127.0.0.1:3105', dependencyTimeout(),
      ),
    },
    {
      provide: EvidenceService,
      inject: [APP_DB, HttpKnowledgeClient],
      useFactory: (db: TenantDatabase, knowledge: HttpKnowledgeClient) => new EvidenceService(db, knowledge),
    },
    {
      provide: EvidenceContext,
      inject: [APP_DB, HttpKnowledgeClient, HttpLibraryClient],
      useFactory: (db: TenantDatabase, knowledge: HttpKnowledgeClient, library: HttpLibraryClient) =>
        new EvidenceContext(db, knowledge, library),
    },
    {
      provide: EvidenceBatch,
      inject: [APP_DB, SYSTEM_DB, HttpKnowledgeClient],
      useFactory: (appDb: TenantDatabase, systemDb: TenantDatabase, knowledge: HttpKnowledgeClient) =>
        new EvidenceBatch(appDb, systemDb, knowledge),
    },
  ],
})
export class EvidenceModule {}
