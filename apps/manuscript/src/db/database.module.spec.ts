// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseModule } from './database.module';

describe('DatabaseModule', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('thiếu DATABASE_APP_URL thì không khởi động', async () => {
    vi.stubEnv('DATABASE_APP_URL', undefined);
    vi.stubEnv('DATABASE_SYSTEM_URL', 'postgres://test@localhost/manuscript');
    await expect(Test.createTestingModule({ imports: [DatabaseModule] }).compile()).rejects.toThrow(
      'thiếu biến môi trường DATABASE_APP_URL',
    );
  });
});
