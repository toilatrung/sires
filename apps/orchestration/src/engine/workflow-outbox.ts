// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable, type BeforeApplicationShutdown, type OnApplicationBootstrap } from '@nestjs/common';
import { OutboxRelay } from '@sires/platform';
import { WORKFLOW_DATABASE, type WorkflowDatabase } from './workflow-engine.service';

@Injectable()
export class WorkflowOutbox implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly relay?: OutboxRelay;

  constructor(@Inject(WORKFLOW_DATABASE) database: Pick<WorkflowDatabase, 'system'>) {
    const amqpUrl = process.env.RABBITMQ_URL?.trim();
    if (database.system && amqpUrl) {
      this.relay = new OutboxRelay({ db: database.system, amqpUrl, service: 'orchestration' });
    }
  }

  onApplicationBootstrap(): void {
    this.relay?.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.relay?.stop();
  }
}
