// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import {
  Controller, Get, Header, HttpCode, Inject, Injectable, type OnApplicationShutdown, Param, Post, UseGuards,
} from '@nestjs/common';
import type { AgentCoreInternal, IdentityInternal } from '@sires/contracts';
import {
  InternalCallers, ProblemException, ServiceAuth, type ServiceAuthContext, ServiceAuthGuard, ServiceTokenClient,
  isUuid, withAccountTransaction, writeEvent,
} from '@sires/platform';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { assertProviderConnectionTransition } from '../domain/state-machines';

type Envelope = IdentityInternal.operations['getProviderSecretEnvelope']['responses'][200]['content']['application/json'];
type CheckReply = AgentCoreInternal.operations['testProviderConnection']['responses'][200]['content']['application/json'];
type Model = NonNullable<CheckReply['models']>[number];
type ProviderError = NonNullable<NonNullable<CheckReply['error']>['code']>;
type ConnectionRow = {
  id: string;
  account_id: string;
  name: string;
  provider: Envelope['provider'];
  base_url: string;
  key_hint: string;
  test_status: CheckReply['status'];
  last_tested_at: Date | null;
  last_error: { code: ProviderError } | null;
  available_models: Model[];
  created_at: Date;
  created_by: ServiceAuthContext['actor'];
  updated_at: Date | null;
  updated_by: ServiceAuthContext['actor'] | null;
  row_version: number;
};

const AGENT_CORE_URL = 'http://agent-core.sires.svc.cluster.local:8080';
const ERROR_CODES = new Set<ProviderError>([
  'auth_failed', 'permission_denied', 'model_not_found', 'rate_limited', 'quota_exceeded',
  'context_too_long', 'content_refused', 'timeout', 'provider_unavailable',
  'invalid_response', 'network_error', 'invalid_request',
]);
const MODEL_CAPABILITIES = new Set(['tool_use', 'structured_output', 'image_input', 'pdf_input', 'embedding']);

function notFound(): ProblemException {
  return new ProblemException('not_found', { detail: 'Không tìm thấy kết nối provider.' });
}

function temporarilyUnavailable(): ProblemException {
  return new ProblemException('service_unavailable', { detail: 'Chưa thể kiểm tra kết nối provider. Vui lòng thử lại.' });
}

function readCheckReply(body: unknown): CheckReply {
  if (!body || typeof body !== 'object') throw temporarilyUnavailable();
  const reply = body as CheckReply;
  if (reply.status !== 'Valid' && reply.status !== 'Invalid') {
    // Untested is the outcome of this attempt, never a value to overwrite in the database.
    throw temporarilyUnavailable();
  }
  if (typeof reply.testedAt !== 'string' || !Number.isFinite(Date.parse(reply.testedAt))) {
    throw temporarilyUnavailable();
  }
  if (reply.status === 'Invalid') {
    if (!reply.error?.code || !ERROR_CODES.has(reply.error.code)) throw temporarilyUnavailable();
    return { status: reply.status, testedAt: reply.testedAt, error: { code: reply.error.code } };
  }
  if (!Array.isArray(reply.models)) throw temporarilyUnavailable();
  const models = reply.models.map((model) => {
    if (typeof model?.id !== 'string' || !model.id) throw temporarilyUnavailable();
    const result: Model = { id: model.id };
    if (typeof model.verified === 'boolean') result.verified = model.verified;
    if (Array.isArray(model.capabilities)) {
      result.capabilities = model.capabilities.filter((item) => MODEL_CAPABILITIES.has(item));
    }
    if (Number.isSafeInteger(model.contextWindow) && (model.contextWindow ?? 0) > 0) {
      result.contextWindow = model.contextWindow;
    }
    return result;
  });
  return { status: reply.status, testedAt: reply.testedAt, models };
}

function publicConnection(row: ConnectionRow) {
  return {
    id: row.id, accountId: row.account_id, name: row.name, provider: row.provider, baseUrl: row.base_url,
    keyHint: row.key_hint, testStatus: row.test_status, availableModels: row.available_models,
    createdAt: row.created_at, createdBy: row.created_by, rowVersion: row.row_version,
    ...(row.last_tested_at === null ? {} : { lastTestedAt: row.last_tested_at }),
    ...(row.last_error === null ? {} : { lastError: row.last_error }),
    ...(row.updated_at === null ? {} : { updatedAt: row.updated_at }),
    ...(row.updated_by === null ? {} : { updatedBy: row.updated_by }),
  };
}

@Injectable()
export class ProviderConnections implements OnApplicationShutdown {
  private appPool?: Pool;
  private systemPool?: Pool;

  constructor(@Inject(ServiceTokenClient) private readonly client: ServiceTokenClient) {}

  private pool(role: 'app' | 'system'): Pool {
    const connectionString = process.env[role === 'app' ? 'DATABASE_APP_URL' : 'DATABASE_SYSTEM_URL'];
    if (!connectionString) throw temporarilyUnavailable();
    if (role === 'app') return this.appPool ??= new Pool({ connectionString });
    return this.systemPool ??= new Pool({ connectionString });
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.appPool?.end(), this.systemPool?.end()]);
  }

  async envelope(connectionId: string, accountId: string | undefined): Promise<Envelope> {
    if (!isUuid(accountId) || !isUuid(connectionId)) throw notFound();
    // The app role cannot read ciphertext. The key lookup always binds both IDs from the guarded request.
    const { rows: [row] } = await this.pool('system').query<{
      id: string; account_id: string; provider: Envelope['provider']; base_url: string;
      ciphertext: Buffer; nonce: Buffer; wrapped_dek: Buffer; kek_version: string;
    }>(
      `SELECT c.id, c.account_id, c.provider, c.base_url,
              s.ciphertext, s.nonce, s.wrapped_dek, s.kek_version
         FROM app.provider_connection c
         JOIN app.provider_secret s ON s.account_id = c.account_id AND s.connection_id = c.id
        WHERE c.account_id = $1 AND c.id = $2`,
      [accountId, connectionId],
    );
    if (!row) throw notFound();
    return {
      connectionId: row.id, provider: row.provider, baseUrl: row.base_url,
      ciphertext: row.ciphertext.toString('base64'), nonce: row.nonce.toString('base64'),
      wrappedDek: row.wrapped_dek.toString('base64'), kekKeyId: row.kek_version,
      aad: `${row.account_id}|${row.id}`,
    };
  }

  async check(connectionId: string, caller: ServiceAuthContext | undefined) {
    const accountId = caller?.accountId;
    if (!caller || !isUuid(accountId) || caller.actor.type !== 'researcher') {
      throw new ProblemException('caller_not_allowed');
    }
    if (!isUuid(connectionId)) throw notFound();
    const db = drizzle(this.pool('app'));
    const before = await withAccountTransaction(db, accountId, async (tx) => {
      const { rows: [row] } = await tx.execute<Pick<ConnectionRow, 'row_version' | 'test_status'>>(sql`
        SELECT row_version, test_status FROM app.provider_connection
        WHERE account_id = ${accountId} AND id = ${connectionId}`);
      if (!row) throw notFound();
      return row;
    });

    let response: Response;
    try {
      const endpoint = new URL('/internal/provider-connections/test', process.env['AGENT_CORE_INTERNAL_URL'] ?? AGENT_CORE_URL);
      response = await this.client.fetch('agent-core', endpoint, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ connectionId }), signal: AbortSignal.timeout(20_000), redirect: 'error',
      }, { component: 'provider-check', accountId });
    } catch {
      throw temporarilyUnavailable();
    }
    if (response.status === 404) throw notFound();
    if (!response.ok) throw temporarilyUnavailable();
    const result = readCheckReply(await response.json().catch(() => undefined));
    if (before.test_status !== result.status) assertProviderConnectionTransition(before.test_status, result.status);

    return withAccountTransaction(db, accountId, async (tx) => {
      const { rows: [updated] } = await tx.execute<ConnectionRow>(sql`
        UPDATE app.provider_connection
        SET test_status = ${result.status}, last_tested_at = ${result.testedAt},
            last_error = ${result.error?.code ? JSON.stringify({ code: result.error.code }) : null}::jsonb,
            available_models = ${JSON.stringify(result.models ?? [])}::jsonb,
            updated_by = ${JSON.stringify(caller.actor)}::jsonb
        WHERE account_id = ${accountId} AND id = ${connectionId} AND row_version = ${before.row_version}
        RETURNING *`);
      if (!updated) throw new ProblemException('service_unavailable', {
        detail: 'Kết nối đã thay đổi trong khi kiểm tra. Vui lòng thử lại.',
      });
      if (before.test_status !== result.status) {
        await writeEvent(tx, {
          producer: 'identity', type: 'provider_connection.changed', accountId, actor: caller.actor,
          aggregate: { type: 'provider_connection', id: connectionId, version: updated.row_version },
          data: { connectionId, change: 'test_status_changed', testStatus: result.status },
        });
      }
      return publicConnection(updated);
    });
  }
}

@Controller('internal/provider-connections')
@UseGuards(ServiceAuthGuard)
export class ProviderEnvelopeController {
  constructor(@Inject(ProviderConnections) private readonly connections: ProviderConnections) {}

  @Get(':connectionId/secret')
  @InternalCallers('agent-core', 'knowledge')
  @Header('Cache-Control', 'no-store')
  getEnvelope(@Param('connectionId') connectionId: string, @ServiceAuth() caller?: ServiceAuthContext) {
    return this.connections.envelope(connectionId, caller?.accountId);
  }
}

@Controller('provider-connections')
@UseGuards(ServiceAuthGuard)
export class ProviderCheckController {
  constructor(@Inject(ProviderConnections) private readonly connections: ProviderConnections) {}

  @Post(':connectionId/test')
  @HttpCode(200)
  @InternalCallers('gateway')
  check(@Param('connectionId') connectionId: string, @ServiceAuth() caller?: ServiceAuthContext) {
    return this.connections.check(connectionId, caller);
  }
}
