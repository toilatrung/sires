// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { createServiceApp, deriveDevServiceKeys, HealthController, issueServiceToken } from '@sires/platform';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from './app.module';
import { BibliographyModule } from './bibliography/bibliography.module';
import { BuildsModule } from './builds/builds.module';
import { KpiModule } from './kpi/kpi.module';
import { manifest } from './manifest';
import { ProposalsModule } from './proposals/proposals.module';
import { configureManuscriptHttp } from './revisions/manuscript-http';
import { RevisionsModule } from './revisions/revisions.module';

describe('manuscript AppModule', () => {
  const seed = 'manuscript-tests-only';

  beforeEach(() => {
    vi.stubEnv('DATABASE_APP_URL', 'postgres://test:test@127.0.0.1:1/manuscript');
    vi.stubEnv('DATABASE_SYSTEM_URL', 'postgres://test:test@127.0.0.1:1/manuscript');
    vi.stubEnv('RABBITMQ_URL', 'amqp://localhost:1');
    vi.stubEnv('S3_ENDPOINT', 'http://localhost:9000');
    vi.stubEnv('S3_MANUSCRIPT_BUCKET', 'manuscript-test');
    vi.stubEnv('S3_ACCESS_KEY', 'manuscript-test');
    vi.stubEnv('S3_SECRET_KEY', 'manuscript-test-secret');
    vi.stubEnv('MANUSCRIPT_MAX_FILE_BYTES', '1024');
    vi.stubEnv('SERVICE_AUTH_DEV_SEED', seed);
    vi.stubEnv('SERVICE_AUTH_PRIVATE_KEY', undefined);
    vi.stubEnv('SERVICE_AUTH_PUBLIC_KEYS', undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('wires the health endpoint with this service manifest', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(moduleRef.get(HealthController).check()).toEqual({ service: 'manuscript', status: 'ok' });
    await moduleRef.close();
  });

  it('nạp module khung (spec B3)', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    for (const module of [RevisionsModule, ProposalsModule, BibliographyModule, BuildsModule, KpiModule]) {
      expect(moduleRef.get(module), module.name).toBeInstanceOf(module);
    }
    // Service vẫn khởi động với khung module và /health trả đúng qua HTTP.
    const app = moduleRef.createNestApplication();
    try {
      await app.listen(0, '127.0.0.1');
      const response = await fetch(`${await app.getUrl()}/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ service: 'manuscript', status: 'ok' });
    } finally {
      await app.close();
    }
  });

  it('Fastify đọc merge patch và áp giới hạn JSON của revision', async () => {
    const maxFileBytes = 200_000;
    const app = await createServiceApp(AppModule, manifest, { logDestination: { write: () => {} } });
    configureManuscriptHttp(app, maxFileBytes);
    try {
      await app.init();
      const accountId = randomUUID();
      const projectId = randomUUID();
      const signer = deriveDevServiceKeys(seed).signer('gateway');
      const token = await issueServiceToken(signer, {
        audience: 'manuscript',
        accountId,
        projectId,
        actor: { type: 'researcher', accountId },
      });
      const route = `/projects/${projectId}/manuscript`;
      const fastify = app.getHttpAdapter().getInstance();
      const headers = { authorization: `Bearer ${token}` };
      const patch = await fastify.inject({
        method: 'PATCH',
        url: route,
        headers: { ...headers, 'content-type': 'application/merge-patch+json' },
        payload: JSON.stringify({ compiler: 'lualatex' }),
      });
      expect(patch.statusCode).toBe(400);
      expect(patch.json()).toMatchObject({ code: 'validation_failed', errors: [{ field: 'compiler' }] });
      const submit = (bytes: number) =>
        fastify.inject({
          method: 'POST',
          url: `${route}/revisions`,
          headers: { ...headers, 'content-type': 'application/json' },
          payload: JSON.stringify({
            baseRevisionId: randomUUID(),
            changes: [{ path: '../invalid.tex', operation: 'add', content: 'x'.repeat(bytes) }],
          }),
        });
      expect((await submit(1_100_000)).statusCode).toBe(400);
      expect((await submit(1_300_000)).statusCode).toBe(413);
    } finally {
      await app.close();
    }
  });
});
