// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  deriveDevServiceKeys,
  issueAgentRunToken,
  issueServiceToken,
  ProblemJsonFilter,
  type ServiceName,
} from '@sires/platform';
import { startMinio } from '@sires/testing';
import { Client } from 'minio';
import { vi } from 'vitest';
import { AppModule } from '../app.module';
import { seedProject, startManuscriptPostgres, type ManuscriptPostgres } from '../db/database.testkit';
import { runMigrations } from '../db/migrate';
import { ManuscriptMessaging } from './project-lifecycle.consumer';

const DATABASE = 'manuscript_revision_test';
const SEED = 'manuscript-integration-test-seed';
const keys = deriveDevServiceKeys(SEED);

export async function startRevisionsTest() {
  let postgres: ManuscriptPostgres | undefined;
  let storage: Awaited<ReturnType<typeof startMinio>> | undefined;
  let app: INestApplication | undefined;
  const stop = async () => {
    try {
      await app?.close();
    } finally {
      await Promise.all([postgres?.stop(), storage?.stop()]);
      vi.unstubAllEnvs();
    }
  };
  try {
    postgres = await startManuscriptPostgres();
    storage = await startMinio();
    await postgres.createDatabase(DATABASE);
    await runMigrations(postgres.url(DATABASE, 'migrator'));
    const bucket = 'manuscript-revisions-test';
    const client = new Client({
      endPoint: storage.host,
      port: storage.port,
      useSSL: false,
      accessKey: storage.accessKey,
      secretKey: storage.secretKey,
    });
    await client.makeBucket(bucket);
    vi.stubEnv('DATABASE_APP_URL', postgres.url(DATABASE, 'app'));
    vi.stubEnv('DATABASE_SYSTEM_URL', postgres.url(DATABASE, 'system'));
    vi.stubEnv('S3_ENDPOINT', storage.endpoint);
    vi.stubEnv('S3_MANUSCRIPT_BUCKET', bucket);
    vi.stubEnv('S3_ACCESS_KEY', storage.accessKey);
    vi.stubEnv('S3_SECRET_KEY', storage.secretKey);
    vi.stubEnv('MANUSCRIPT_MAX_FILE_BYTES', '1024');
    vi.stubEnv('SERVICE_AUTH_DEV_SEED', SEED);
    vi.stubEnv('SERVICE_AUTH_PRIVATE_KEY', undefined);
    vi.stubEnv('SERVICE_AUTH_PUBLIC_KEYS', undefined);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ManuscriptMessaging)
      .useValue({})
      .compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalFilters(new ProblemJsonFilter());
    await app.listen(0, '127.0.0.1');
    const endpoint = await app.getUrl();
    const pg = postgres;
    const project = async (state?: Parameters<typeof seedProject>[2], accountId = randomUUID()) => ({
      accountId,
      projectId: await pg.asRole(DATABASE, 'system', undefined, (client) => seedProject(client, accountId, state)),
    });
    const agentRunToken = (scope: { accountId: string; projectId?: string }, read: string[]) =>
      issueAgentRunToken(keys.signer('orchestration'), {
        ...scope,
        audience: ['manuscript'],
        agent: 'writing',
        agentRunId: randomUUID(),
        agentScope: { read },
      });
    const request = async (
      scope: Awaited<ReturnType<typeof project>>,
      route = '',
      options: {
        method?: string;
        payload?: unknown;
        key?: string;
        ifMatch?: string;
        caller?: ServiceName;
        token?: string;
        internal?: boolean;
      } = {},
    ) => {
      const caller = options.caller ?? 'gateway';
      const token =
        options.token ??
        (await issueServiceToken(keys.signer(caller), {
          audience: 'manuscript',
          actor:
            caller === 'gateway'
              ? { type: 'researcher', accountId: scope.accountId }
              : { type: 'system', component: caller },
          accountId: scope.accountId,
          projectId: scope.projectId,
        }));
      const headers = new Headers({ Authorization: `Bearer ${token}` });
      if (options.payload !== undefined) headers.set('Content-Type', 'application/json');
      if (options.key) headers.set('Idempotency-Key', options.key);
      if (options.ifMatch) headers.set('If-Match', options.ifMatch);
      return fetch(`${endpoint}${options.internal ? '/internal' : ''}/projects/${scope.projectId}/manuscript${route}`, {
        method: options.method,
        headers,
        body: options.payload === undefined ? undefined : JSON.stringify(options.payload),
      });
    };
    const init = async (scope: Awaited<ReturnType<typeof project>>, mode = 'Blank', key = randomUUID()) => {
      const response = await request(scope, '', { method: 'POST', key, payload: { initMode: mode } });
      if (response.status !== 201) throw new Error(`init returned ${response.status}: ${await response.text()}`);
      return (await response.json()) as { id: string; currentRevisionId: string; rowVersion: number };
    };
    const blobCount = async (accountId: string) => {
      let total = 0;
      for await (const item of client.listObjectsV2(bucket, `manuscript/acct/${accountId}/blobs/`, true)) {
        if ((item as { name?: string }).name) total += 1;
      }
      return total;
    };
    return { stop, request, project, init, agentRunToken, blobCount, pg, database: DATABASE };
  } catch (error) {
    await stop();
    throw error;
  }
}
