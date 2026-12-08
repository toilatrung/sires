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

  it('Fastify đọc merge patch và giới hạn từng file, không giới hạn cả lô (H9, EC28)', async () => {
    const maxFileBytes = 200_000;
    vi.stubEnv('MANUSCRIPT_MAX_FILE_BYTES', String(maxFileBytes));
    const app = await createServiceApp(AppModule, manifest, { logDestination: { write: () => {} } });
    configureManuscriptHttp(app);
    try {
      await app.init();
      const accountId = randomUUID();
      const projectId = randomUUID();
      const keys = deriveDevServiceKeys(seed);
      const token = (caller: 'gateway' | 'planning') =>
        issueServiceToken(keys.signer(caller), {
          audience: 'manuscript',
          accountId,
          projectId,
          actor: caller === 'gateway' ? { type: 'researcher', accountId } : { type: 'system', component: caller },
        });
      const fastify = app.getHttpAdapter().getInstance();
      const patch = await fastify.inject({
        method: 'PATCH',
        url: `/projects/${projectId}/manuscript`,
        headers: { authorization: `Bearer ${await token('gateway')}`, 'content-type': 'application/merge-patch+json' },
        payload: JSON.stringify({ compiler: 'lualatex' }),
      });
      expect(patch.statusCode).toBe(400);
      expect(patch.json()).toMatchObject({ code: 'validation_failed', errors: [{ field: 'compiler' }] });

      // Lô 11 file, file nào cũng đúng bằng giới hạn: thân lớn hơn nhiều so với giới hạn một file.
      const batch = (last: { path: string; content: string }) => [
        ...Array.from({ length: 10 }, (_, index) => ({
          path: `sections/part-${index}.tex`,
          content: 'x'.repeat(maxFileBytes),
        })),
        last,
      ];
      const routes = [
        {
          caller: 'gateway' as const,
          url: `/projects/${projectId}/manuscript/revisions`,
          field: 'changes',
          body: (files: { path: string; content: string }[]) => ({
            baseRevisionId: randomUUID(),
            changes: files.map((file) => ({ ...file, operation: 'add' })),
          }),
        },
        {
          caller: 'planning' as const,
          url: `/internal/projects/${projectId}/manuscript/manual-submission-revisions`,
          field: 'files',
          body: (files: { path: string; content: string }[]) => ({
            taskId: randomUUID(),
            submittedBy: { type: 'researcher', accountId },
            files,
          }),
        },
      ];
      for (const route of routes) {
        const send = async (files: { path: string; content: string }[]) => {
          const payload = JSON.stringify(route.body(files));
          return {
            bytes: Buffer.byteLength(payload),
            response: await fastify.inject({
              method: 'POST',
              url: route.url,
              headers: {
                authorization: `Bearer ${await token(route.caller)}`,
                'content-type': 'application/json',
                'idempotency-key': randomUUID(),
              },
              payload,
            }),
          };
        };
        // Lô hợp lệ về dung lượng vào tới handler: lỗi duy nhất là đường dẫn của file cuối.
        const reached = await send(batch({ path: '../outside.tex', content: 'x'.repeat(maxFileBytes) }));
        expect(reached.bytes).toBeGreaterThan(maxFileBytes * 6 + 64 * 1024);
        expect(reached.response.statusCode, route.url).toBe(400);
        expect(reached.response.json()).toMatchObject({ errors: [{ field: `${route.field}.10.path` }] });
        // Một file vượt một byte (ký tự hai byte UTF-8) thì cả lô bị từ chối trước khi ghi.
        const oversized = await send(batch({ path: 'sections/last.tex', content: `${'đ'.repeat(maxFileBytes / 2)}x` }));
        expect(oversized.response.statusCode, route.url).toBe(413);
        expect(oversized.response.json()).toMatchObject({ code: 'payload_too_large' });
      }
    } finally {
      await app.close();
    }
  });
});
