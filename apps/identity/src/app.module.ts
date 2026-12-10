// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Module } from '@nestjs/common';
import { HealthModule } from '@sires/platform';
import { EnvelopeModule } from './envelope';
import { manifest } from './manifest';
import { ProvidersModule } from './providers/providers.module';

@Module({
  imports: [HealthModule.forService(manifest), EnvelopeModule, ProvidersModule],
})
export class AppModule {}
