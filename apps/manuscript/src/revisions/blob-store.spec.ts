// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createHash, randomUUID } from 'node:crypto';
import { startMinio, type StartedMinio } from '@sires/testing';
import { Client } from 'minio';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlobStore, loadBlobConfig } from './blob-store';

describe('Manuscript blob store', () => {
  const bucket = 'manuscript-test';
  let server: StartedMinio;
  let client: Client;

  beforeAll(async () => {
    server = await startMinio();
    client = new Client({
      endPoint: server.host,
      port: server.port,
      useSSL: false,
      accessKey: server.accessKey,
      secretKey: server.secretKey,
    });
    await client.makeBucket(bucket);
  }, 150_000);
  afterAll(async () => server?.stop());

  beforeEach(() => {
    vi.stubEnv('S3_ENDPOINT', server.endpoint);
    vi.stubEnv('S3_MANUSCRIPT_BUCKET', bucket);
    vi.stubEnv('S3_ACCESS_KEY', server.accessKey);
    vi.stubEnv('S3_SECRET_KEY', server.secretKey);
    vi.stubEnv('MANUSCRIPT_MAX_FILE_BYTES', '8');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('ghi và đọc theo hash và khử trùng lặp (EC29)', async () => {
    const store = new BlobStore();
    const accountId = randomUUID();
    const input = Buffer.from('abc');
    const sha256 = createHash('sha256').update(input).digest('hex');
    const contentRef = `manuscript/acct/${accountId}/blobs/${sha256}`;
    expect(await Promise.all([store.put(accountId, input), store.put(accountId, input)])).toEqual([
      { sha256, contentRef, sizeBytes: 3 },
      { sha256, contentRef, sizeBytes: 3 },
    ]);
    const original = await client.statObject(bucket, contentRef);
    expect(await store.put(accountId, input)).toEqual({ sha256, contentRef, sizeBytes: 3 });
    expect(await client.statObject(bucket, contentRef)).toEqual(original);
    expect(await store.get(accountId, sha256)).toEqual(input);
    expect(await store.exists(randomUUID(), sha256)).toBe(false);
  });

  it('vượt giới hạn (EC28)', async () => {
    const store = new BlobStore();
    const accountId = randomUUID();
    const input = Buffer.alloc(9);
    await expect(store.put(accountId, input)).rejects.toMatchObject({ code: 'payload_too_large' });
    expect(await store.exists(accountId, createHash('sha256').update(input).digest('hex'))).toBe(false);
  });

  it('chuyển lỗi storage lên giao dịch (EC29)', async () => {
    vi.stubEnv('S3_MANUSCRIPT_BUCKET', 'missing-bucket');
    await expect(new BlobStore().put(randomUUID(), Buffer.from('a'))).rejects.toMatchObject({ code: 'NoSuchBucket' });
  });

  it('thiếu cấu hình thì không khởi động', () => {
    vi.stubEnv('MANUSCRIPT_MAX_FILE_BYTES', undefined);
    expect(() => loadBlobConfig()).toThrow('MANUSCRIPT_MAX_FILE_BYTES');
  });
});
