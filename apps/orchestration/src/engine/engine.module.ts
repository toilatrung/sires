// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Module } from '@nestjs/common';
import { SERVICE_AUTH_ENV, SERVICE_AUTH_OPTIONS, ServiceAuthGuard, serviceAuthKeysFromEnv } from '@sires/platform';
import { WorkflowController } from './workflow.controller';
import { WORKFLOW_DISPATCH, WORKFLOW_ENGINE, type WorkflowDispatch } from './workflow-engine';
import { WORKFLOW_DATABASE, WorkflowDatabase, WorkflowEngineService } from './workflow-engine.service';
import { WorkflowOutbox } from './workflow-outbox';

@Module({
  controllers: [WorkflowController],
  providers: [
    { provide: WORKFLOW_DATABASE, useClass: WorkflowDatabase },
    WorkflowEngineService,
    WorkflowOutbox,
    { provide: WORKFLOW_ENGINE, useExisting: WorkflowEngineService },
    {
      provide: WORKFLOW_DISPATCH,
      useValue: { dispatch: async () => 'accepted' } satisfies WorkflowDispatch,
    },
    {
      provide: SERVICE_AUTH_OPTIONS,
      useFactory: () => ({
        service: 'orchestration',
        publicKeys: Object.values(SERVICE_AUTH_ENV).some((key) => process.env[key])
          ? serviceAuthKeysFromEnv('orchestration').publicKeys
          : { get: () => undefined },
      }),
    },
    ServiceAuthGuard,
  ],
  exports: [WORKFLOW_ENGINE],
})
export class EngineModule {}
