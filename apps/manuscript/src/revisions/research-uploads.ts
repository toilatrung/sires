// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable } from '@nestjs/common';
import { ProblemException, ServiceTokenClient } from '@sires/platform';
import type { ResearchInternal } from '@sires/contracts';
import { createHash } from 'node:crypto';
import { BlobStore } from './blob-store';
import { validation } from './revision-input';

type Upload = ResearchInternal.operations['getFileUploadInternal']['responses'][200]['content']['application/json'];

@Injectable()
export class ResearchUploads {
  constructor(
    @Inject(ServiceTokenClient) private readonly client: ServiceTokenClient,
    @Inject(BlobStore) private readonly blobs: BlobStore,
  ) {}

  async get(id: string, scope: { accountId: string; projectId: string }): Promise<Buffer> {
    const base = process.env.RESEARCH_INTERNAL_URL;
    if (!base) throw new ProblemException('service_unavailable');
    try {
      const signal = AbortSignal.timeout(15_000);
      const metadata = await this.client.fetch(
        'research',
        new URL(`/internal/file-uploads/${id}`, base),
        { signal, redirect: 'error' },
        { component: 'manuscript', ...scope },
      );
      if (metadata.status === 404) return validation('fileUploadId');
      if (!metadata.ok) throw new ProblemException('service_unavailable');
      const result = (await metadata.json()) as Upload;
      if (result.fileUploadId !== id) return validation('fileUploadId');
      if (
        typeof result.sizeBytes !== 'number' ||
        !Number.isSafeInteger(result.sizeBytes) ||
        result.sizeBytes < 0 ||
        typeof result.contentHash !== 'string' ||
        !/^[0-9a-f]{64}$/.test(result.contentHash) ||
        typeof result.downloadUrl !== 'string'
      )
        throw new ProblemException('service_unavailable');
      this.blobs.assertSize(result.sizeBytes);
      const url = new URL(result.downloadUrl);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
        throw new ProblemException('service_unavailable');
      }
      const response = await fetch(url, { signal, redirect: 'error' });
      if (!response.ok || !response.body) throw new ProblemException('service_unavailable');
      const reader = response.body.getReader();
      const chunks: Buffer[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          this.blobs.assertSize(size);
          if (size > result.sizeBytes) return validation('fileUploadId');
          chunks.push(Buffer.from(value));
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      const bytes = Buffer.concat(chunks, size);
      if (size !== result.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== result.contentHash) {
        return validation('fileUploadId');
      }
      return bytes;
    } catch (error) {
      if (error instanceof ProblemException) throw error;
      throw new ProblemException('service_unavailable');
    }
  }
}
