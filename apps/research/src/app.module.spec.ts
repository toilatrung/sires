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
      const evidencePath = `${origin}/projects/${projectId}/evidence`;
      expect((await fetch(`${evidencePath}/invalid-id`, { headers: auth(gateway) })).status).toBe(400);
      expect((await fetch(`${evidencePath}/${randomUUID()}`, { headers: auth(orchestration) })).status).toBe(403);
      const batchPath = `${origin}/internal/projects/${projectId}/evidence`;
      expect((await fetch(batchPath, { method: 'POST', headers: auth(gateway) })).status).toBe(403);
      const meta = {
        agentRunId: accountId, outputIndex: 0,
        provenance: { createdBy: { type: 'agent', agent: 'synthesis', agentRunId: accountId }, inputs: [] },
      };
      expect((await fetch(batchPath, {
        method: 'POST', headers: { ...auth(orchestration), 'content-type': 'application/json' },
        body: JSON.stringify({ meta, items: [] }),
      })).status).toBe(400);
      const oversized = JSON.stringify({
        meta, items: Array.from({ length: 101 }, () => ({ quote: 'test', referenceId: randomUUID(), chunkId: randomUUID() })),
      });
      expect((await fetch(batchPath, {
        method: 'POST', headers: { ...auth(orchestration), 'content-type': 'application/json', 'idempotency-key': 'test-excess-1' },
        body: oversized,
      })).status).toBe(400);
    } finally {
      await app.close();
    }
  }, 30_000);
});
