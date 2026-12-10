// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Module } from '@nestjs/common';
import { SERVICE_AUTH_OPTIONS, ServiceAuthGuard, ServiceTokenClient, serviceAuthKeysFromEnv } from '@sires/platform';
import { BlobStore } from './blob-store';
import { ManuscriptMessaging } from './project-lifecycle.consumer';
import { ResearchUploads } from './research-uploads';
import { InternalRevisionsController, RevisionsController } from './revisions.controller';
import { RevisionsService } from './revisions.service';

@Module({
  controllers: [RevisionsController, InternalRevisionsController],
  providers: [
    {
      provide: SERVICE_AUTH_OPTIONS,
      useFactory: () => ({ service: 'manuscript', ...serviceAuthKeysFromEnv('manuscript') }),
    },
    ServiceAuthGuard,
    ServiceTokenClient,
    BlobStore,
    ResearchUploads,
    RevisionsService,
    ManuscriptMessaging,
  ],
})
export class RevisionsModule {}
