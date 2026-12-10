// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ProblemException } from '@sires/platform';
import { Client } from 'minio';

export interface BlobInfo {
  sha256: string;
  sizeBytes: number;
  contentRef: string;
}

export function loadBlobConfig(env: NodeJS.ProcessEnv = process.env) {
  const required = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`manuscript: thiếu biến môi trường ${name}`);
    return value;
  };

  let endpoint: URL;
  try {
    endpoint = new URL(required('S3_ENDPOINT'));
  } catch {
    throw new Error('manuscript: S3_ENDPOINT phải là URL HTTP(S)');
  }
  if (
    !['http:', 'https:'].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== '/' ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error('manuscript: S3_ENDPOINT phải là URL HTTP(S) của máy chủ object storage');
  }

  const maxBytes = Number(required('MANUSCRIPT_MAX_FILE_BYTES'));
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 2147483647) {
    throw new Error('manuscript: MANUSCRIPT_MAX_FILE_BYTES phải là số nguyên từ 1 tới 2147483647');
  }
  return {
    endpoint,
    maxBytes,
    bucket: required('S3_MANUSCRIPT_BUCKET'),
    accessKey: required('S3_ACCESS_KEY'),
    secretKey: required('S3_SECRET_KEY'),
  };
}

export function blobRef(accountId: string, sha256: string): string {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(accountId) || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error('Manuscript blob reference is invalid');
  }
  return `manuscript/acct/${accountId.toLowerCase()}/blobs/${sha256}`;
}

@Injectable()
export class BlobStore {
  private readonly config = loadBlobConfig();
  private readonly client = new Client({
    endPoint: this.config.endpoint.hostname,
    port: this.config.endpoint.port ? Number(this.config.endpoint.port) : undefined,
    useSSL: this.config.endpoint.protocol === 'https:',
    accessKey: this.config.accessKey,
    secretKey: this.config.secretKey,
  });

  get maxBytes(): number {
    return this.config.maxBytes;
  }

  assertSize(sizeBytes: number): void {
    if (sizeBytes > this.maxBytes) throw new ProblemException('payload_too_large');
  }

  async exists(accountId: string, sha256: string): Promise<boolean> {
    try {
      await this.client.statObject(this.config.bucket, blobRef(accountId, sha256));
      return true;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error &&
        'code' in error &&
        ['NotFound', 'NoSuchKey'].includes(String(error.code))
      )
        return false;
      throw error;
    }
  }

  async put(accountId: string, bytes: Buffer): Promise<BlobInfo> {
    this.assertSize(bytes.length);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const contentRef = blobRef(accountId, sha256);
    if (!(await this.exists(accountId, sha256))) {
      try {
        await this.client.putObject(this.config.bucket, contentRef, bytes, bytes.length, { 'If-None-Match': '*' });
      } catch (error) {
        if (!(typeof error === 'object' && error && 'code' in error && error.code === 'PreconditionFailed'))
          throw error;
      }
    }
    return { sha256, sizeBytes: bytes.length, contentRef };
  }

  async get(accountId: string, sha256: string): Promise<Buffer> {
    const stream = await this.client.getObject(this.config.bucket, blobRef(accountId, sha256));
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }
}
