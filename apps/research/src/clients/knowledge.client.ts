// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { KnowledgeInternal } from '@sires/contracts';
import type { ServiceTokenClient } from '@sires/platform';

type Operations = KnowledgeInternal.operations;
type Request<K extends keyof Operations> = NonNullable<Operations[K]['requestBody']>['content']['application/json'];
type ResponseBody<K extends keyof Operations> = Operations[K]['responses'][200]['content']['application/json'];

export interface DependencyScope {
  accountId: string;
  projectId: string;
}

export interface KnowledgeClient {
  retrieveEvidence(input: Request<'retrieveEvidence'>, scope?: DependencyScope): Promise<ResponseBody<'retrieveEvidence'>>;
  getChunks(input: Request<'getChunks'>, scope?: DependencyScope): Promise<ResponseBody<'getChunks'>>;
  verifyQuotes(input: Request<'verifyQuotes'>, scope?: DependencyScope): Promise<ResponseBody<'verifyQuotes'>>;
}

export class ResearchDependencyError extends Error {
  constructor(
    readonly service: 'knowledge' | 'library',
    readonly operation: string,
    readonly status?: number,
  ) {
    super(`${service} ${operation} failed${status === undefined ? '' : ` (${status})`}`);
  }
}

export async function callResearchDependency<T>(
  client: Pick<ServiceTokenClient, 'fetch'>,
  service: 'knowledge' | 'library',
  baseUrl: string,
  path: string,
  operation: string,
  input: unknown,
  timeoutMs: number,
  scope?: DependencyScope,
): Promise<T> {
  try {
    const result = await client.fetch(service, new URL(path, baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(timeoutMs),
    }, { component: 'research-evidence', ...scope });
    if (!result.ok) throw new ResearchDependencyError(service, operation, result.status);
    return await result.json() as T;
  } catch (error) {
    if (error instanceof ResearchDependencyError) throw error;
    throw new ResearchDependencyError(service, operation);
  }
}

export class HttpKnowledgeClient implements KnowledgeClient {
  constructor(
    private readonly tokenClient: Pick<ServiceTokenClient, 'fetch'>,
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
  ) {}

  retrieveEvidence(input: Request<'retrieveEvidence'>, scope?: DependencyScope) {
    return this.post('retrieveEvidence', '/internal/retrievals', input, scope);
  }

  getChunks(input: Request<'getChunks'>, scope?: DependencyScope) {
    return this.post('getChunks', '/internal/chunks/get', input, scope);
  }

  verifyQuotes(input: Request<'verifyQuotes'>, scope?: DependencyScope) {
    return this.post('verifyQuotes', '/internal/chunks/verify-quotes', input, scope);
  }

  private post<K extends keyof Operations>(operation: K, path: string, input: Request<K>, scope?: DependencyScope): Promise<ResponseBody<K>> {
    return callResearchDependency(this.tokenClient, 'knowledge', this.baseUrl, path, operation, input, this.timeoutMs, scope);
  }
}
