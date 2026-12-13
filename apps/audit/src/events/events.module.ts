// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { IncomingMessage, ServerResponse } from 'node:http';
import { type BeforeApplicationShutdown, Inject, Injectable, type MiddlewareConsumer, Module, type NestModule, type OnApplicationBootstrap } from '@nestjs/common';
import type { EventConsumer } from '@sires/platform';
import { AUDIT_MESSAGING_CONFIG, type AuditMessagingConfig, readMessagingConfig } from '../config/messaging';
import { AuditDatabase, DatabaseModule } from '../db/database.module';
import { AUDIT_CATEGORY_TABLE, auditCategoryTable } from './audit-category';
import { AuditEventsController } from './audit-events.controller';
import { AuditEventsService } from './audit-events.service';
import { createAuditConsumer } from './audit-recorded.consumer';

/** Gắn consumer vào vòng đời service. */
@Injectable()
export class AuditConsumerLifecycle implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly consumer: EventConsumer;

  constructor(@Inject(AuditDatabase) db: AuditDatabase, @Inject(AUDIT_MESSAGING_CONFIG) config: AuditMessagingConfig) {
    this.consumer = createAuditConsumer({ ...config, db: db.system });
  }

  /** Không chờ: broker chưa sẵn sàng thì service vẫn lên, consumer tự thử lại (EC11). */
  onApplicationBootstrap(): void {
    void this.consumer.start();
  }

  /** Trước onApplicationShutdown, nơi AuditDatabase đóng pool mà message đang xử lý còn dùng. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.consumer.stop();
  }
}

/**
 * Không operation nào ở đây có body. Bỏ các header mô tả body trước khi Fastify đọc nó: method ghi luôn tới guard rồi
 * nhận 405, thay vì 415 hay 400 vì content-type hoặc JSON (EC20). Giới hạn body của Fastify vì vậy không còn áp dụng:
 * request có body thì đóng kết nối ngay sau phản hồi, không nhận phần body còn lại.
 */
function ignoreBody({ headers }: IncomingMessage, response: ServerResponse, next: () => void): void {
  if (headers['transfer-encoding'] !== undefined || Number(headers['content-length'] ?? 0) > 0) response.setHeader('connection', 'close');
  for (const header of ['content-type', 'content-length', 'transfer-encoding']) delete headers[header];
  next();
}

@Module({
  imports: [DatabaseModule],
  controllers: [AuditEventsController],
  providers: [
    { provide: AUDIT_MESSAGING_CONFIG, useFactory: () => readMessagingConfig() },
    { provide: AUDIT_CATEGORY_TABLE, useValue: auditCategoryTable },
    AuditConsumerLifecycle,
    AuditEventsService,
  ],
})
export class EventsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ignoreBody).forRoutes(AuditEventsController);
  }
}
