// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Module } from '@nestjs/common';
import {
  SERVICE_AUTH_OPTIONS,
  ServiceAuthGuard,
  ServiceTokenClient,
  serviceAuthKeysFromEnv,
} from '@sires/platform';
import { ProviderCheckController, ProviderEnvelopeController, ProviderConnections } from './provider-connections';

@Module({
  controllers: [ProviderCheckController, ProviderEnvelopeController],
  providers: [
    {
      provide: SERVICE_AUTH_OPTIONS,
      useFactory: () => ({ service: 'identity', ...serviceAuthKeysFromEnv('identity') }),
    },
    ServiceAuthGuard,
    ServiceTokenClient,
    ProviderConnections,
  ],
})
export class ProvidersModule {}
