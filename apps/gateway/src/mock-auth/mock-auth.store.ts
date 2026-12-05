// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { MOCK_AUTH_OPTIONS, type MockAuthOptions } from './mock-auth.config';

type Kind = 'account' | 'pending' | 'session';

/** Only the explicitly enabled local mock uses this schema; no identity-service DB is read or written. */
@Injectable()
export class MockAuthStore implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;
  private readonly encryptionKey: Buffer;

  constructor(@Inject(MOCK_AUTH_OPTIONS) options: MockAuthOptions) {
    this.pool = new Pool({ connectionString: options.databaseUrl, connectionTimeoutMillis: 5000, max: 10 });
    // An idle connection lost during a local PostgreSQL restart must not crash the web/mock launcher.
    this.pool.on('error', () => {});
    // This key protects mock token records at rest; it is a development credential, never a production KMS.
    this.encryptionKey = createHash('sha256').update(`sires-local-mock:${options.clientSecret}`).digest();
  }

  async onModuleInit() {
    try {
      await this.pool.query(`
        CREATE SCHEMA IF NOT EXISTS mock_auth;
        CREATE TABLE IF NOT EXISTS mock_auth.record (
          kind text NOT NULL CHECK (kind IN ('account','pending','session')),
          key text NOT NULL,
          value jsonb NOT NULL,
          expires_at bigint,
          PRIMARY KEY(kind, key)
        );
        CREATE INDEX IF NOT EXISTS record_expiry_idx ON mock_auth.record(expires_at) WHERE expires_at IS NOT NULL;
      `);
    } catch {
      await this.pool.end();
      throw new Error(
        'PostgreSQL mock chưa sẵn sàng. Kiểm tra SIRES_MOCK_DATABASE_URL hoặc chạy pnpm local:up postgres.',
      );
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  private encode(kind: Kind, value: unknown) {
    if (kind === 'account') return value;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return { encrypted: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64') };
  }

  private decode<T>(kind: Kind, value: unknown): T {
    if (kind === 'account') return value as T;
    const data = Buffer.from((value as { encrypted: string }).encrypted, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8')) as T;
  }

  async sweep(now: number) {
    await this.pool.query('DELETE FROM mock_auth.record WHERE expires_at <= $1', [now]);
  }

  async put<T>(kind: Kind, key: string, value: T, expiresAt: number | null): Promise<void> {
    await this.pool.query('INSERT INTO mock_auth.record(kind,key,value,expires_at) VALUES($1,$2,$3,$4)', [
      kind,
      key,
      JSON.stringify(this.encode(kind, value)),
      expiresAt,
    ]);
  }

  async account<T>(key: string, value: T): Promise<T> {
    await this.pool.query(
      `INSERT INTO mock_auth.record(kind,key,value) VALUES('account',$1,$2) ON CONFLICT DO NOTHING`,
      [key, JSON.stringify(value)],
    );
    const result = await this.pool.query(`SELECT value FROM mock_auth.record WHERE kind='account' AND key=$1`, [key]);
    return result.rows[0].value as T;
  }

  async take<T>(kind: Kind, key: string, now: number): Promise<T | undefined> {
    const result = await this.pool.query(
      'DELETE FROM mock_auth.record WHERE kind=$1 AND key=$2 RETURNING value,expires_at',
      [kind, key],
    );
    const row = result.rows[0];
    return row && (row.expires_at === null || Number(row.expires_at) > now)
      ? this.decode<T>(kind, row.value)
      : undefined;
  }

  async locked<T, R>(
    key: string,
    work: (value: T | undefined) => Promise<{ value?: T; expiresAt?: number; result: R }>,
  ): Promise<R> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const row = (
        await client.query(`SELECT value FROM mock_auth.record WHERE kind='session' AND key=$1 FOR UPDATE`, [key])
      ).rows[0];
      const next = await work(row ? this.decode<T>('session', row.value) : undefined);
      if (next.value) {
        await client.query(`UPDATE mock_auth.record SET value=$2,expires_at=$3 WHERE kind='session' AND key=$1`, [
          key,
          JSON.stringify(this.encode('session', next.value)),
          next.expiresAt,
        ]);
      } else await client.query(`DELETE FROM mock_auth.record WHERE kind='session' AND key=$1`, [key]);
      await client.query('COMMIT');
      return next.result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
