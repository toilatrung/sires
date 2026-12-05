// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Module, type DynamicModule } from '@nestjs/common';
import { MOCK_AUTH_OPTIONS, mockAuthOptions } from './mock-auth.config';
import { MockAuthController } from './mock-auth.controller';
import { MockAuthService } from './mock-auth.service';
import { MockAuthStore } from './mock-auth.store';

@Module({})
export class MockAuthModule {
  static forEnvironment(env: NodeJS.ProcessEnv): DynamicModule | undefined {
    const options = mockAuthOptions(env);
    if (!options) return;
    return {
      module: MockAuthModule,
      controllers: [MockAuthController],
      providers: [{ provide: MOCK_AUTH_OPTIONS, useValue: options }, MockAuthStore, MockAuthService],
    };
  }
}
