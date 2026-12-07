// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { type BeforeApplicationShutdown, Inject, Injectable, Module, type OnApplicationBootstrap } from '@nestjs/common';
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
export class EventsModule {}
