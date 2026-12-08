// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { deriveDevServiceKeys, HealthController, issueServiceToken } from '@sires/platform';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EvidenceModule } from './evidence/evidence.module';
import { ClaimsModule } from './claims/claims.module';
import { VerificationModule } from './verification/verification.module';
import { ArtifactsModule } from './artifacts/artifacts.module';
import { DiagramsModule } from './diagrams/diagrams.module';
import { KpiModule } from './kpi/kpi.module';
import { AppModule } from './app.module';

describe('research AppModule', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('nạp module khung và giữ endpoint health', async () => {
    vi.stubEnv('DATABASE_APP_URL', 'postgresql://127.0.0.1/research_test');
    vi.stubEnv('DATABASE_SYSTEM_URL', 'postgresql://127.0.0.1/research_test');
    vi.stubEnv('RABBITMQ_URL', '');
    const keys = deriveDevServiceKeys('research-app-test-fixture');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.configured({ service: 'research', signer: keys.signer('research'), publicKeys: keys.publicKeys })],
    }).compile();
    expect(moduleRef.get(HealthController).check()).toEqual({ service: 'research', status: 'ok' });
    for (const module of [
      EvidenceModule,
      ClaimsModule,
      VerificationModule,
      ArtifactsModule,
      DiagramsModule,
      KpiModule,
    ]) {
      expect(moduleRef.get(module)).toBeInstanceOf(module);
    }
    const app = moduleRef.createNestApplication();
    try {
      await app.listen(0, '127.0.0.1');
      const response = await fetch(`${await app.getUrl()}/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ service: 'research', status: 'ok' });
      const origin = await app.getUrl();
      const accountId = randomUUID();
      const projectId = randomUUID();
      const gateway = await issueServiceToken(keys.signer('gateway'), {
        audience: 'research', accountId, actor: { type: 'researcher', accountId },
      });
      const orchestration = await issueServiceToken(keys.signer('orchestration'), {
        audience: 'research', accountId, projectId, actor: { type: 'system', component: 'test' },
      });
      const auth = (token: string) => ({ authorization: `Bearer ${token}` });
      expect((await fetch(`${origin}/internal/search?q=anything`, { headers: auth(orchestration) })).status).toBe(403);
      expect((await fetch(`${origin}/internal/search?q=`, { headers: auth(gateway) })).status).toBe(400);
      // H11 gates S07 and S08 until the shared offset helpers merge.
      expect((await fetch(`${origin}/internal/projects/${projectId}/evidence`, {
        method: 'POST', headers: auth(orchestration),
      })).status).toBe(404);
      expect((await fetch(`${origin}/projects/${projectId}/evidence/${randomUUID()}`, {
        headers: auth(gateway),
      })).status).toBe(404);
    } finally {
      await app.close();
    }
  }, 30_000);
});
