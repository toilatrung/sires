// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { isTransient, OutageWait } from './transient';

// The errors of pg, pg-pool and Drizzle themselves are tested in inbox.spec.ts, on PostgreSQL.
const server = (code: string) => new DrizzleQueryError('query', [], Object.assign(new Error('x'), { code, severity: 'ERROR' }));
const network = (code: string) => new DrizzleQueryError('query', [], Object.assign(new Error('x'), { code }));

describe('chỗ lỗi của giao dịch inbox (PID-00002 Lần 8)', () => {
  it('trước handler: hạ tầng, trừ khi PostgreSQL từ chối dữ liệu của message', () => {
    for (const error of [server('25006'), server('28000'), server('42P01'), network('ENOTFOUND'), network('EPIPE'), new Error('x'), undefined]) {
      expect(isTransient(error, { at: 'inbox' })).toBe(true);
    }
    for (const code of ['22021', '22P02', '23514']) expect(isTransient(server(code), { at: 'inbox' })).toBe(false);
  });

  it('trong handler: lỗi của handler khi rollback được, dù là lỗi mạng; lỗi khác là của rollback', () => {
    for (const error of [network('ECONNREFUSED'), server('23505'), server('40002'), new Error('x'), undefined]) {
      expect(isTransient(error, { at: 'handler', failure: { error } })).toBe(false);
      expect(isTransient(new Error('rollback'), { at: 'handler', failure: { error } })).toBe(true);
    }
  });

  it('lúc COMMIT: server từ chối là lỗi của handler, không có câu trả lời là hạ tầng', () => {
    for (const code of ['23503', '23505']) expect(isTransient(server(code), { at: 'commit' })).toBe(false);
    // EPIPE has the shape of a SQLSTATE.
    for (const error of [network('EPIPE'), network('ECONNRESET'), new Error('x')]) expect(isTransient(error, { at: 'commit' })).toBe(true);
  });

  it('40001, 40P01 là tạm thời ở mọi bước, kể cả khi handler bọc lỗi (QC PR #188)', () => {
    for (const code of ['40001', '40P01']) {
      const wrapped = new Error('không lưu được', { cause: server(code) });
      // Without the query and its parameters (NFR-OBS-002).
      const copied = Object.assign(new Error('không lưu được'), { code, severity: 'ERROR' });
      for (const error of [server(code), wrapped, copied]) {
        for (const step of [{ at: 'inbox' }, { at: 'handler', failure: { error } }, { at: 'commit' }] as const) {
          expect(isTransient(error, step), `${code} ${step.at}`).toBe(true);
        }
      }
    }
    // The same code raised by the trigger of row_version; PostgreSQL leaves the schema out when it is in the search_path.
    for (const name of ['app.tg_row_version()', 'tg_row_version()']) {
      const error = Object.assign(new Error('x'), { code: '40001', severity: 'ERROR', where: `PL/pgSQL function ${name} line 6 at RAISE` });
      expect(isTransient(error, { at: 'handler', failure: { error } }), name).toBe(false);
    }
    // A chain of causes that loops ends.
    const loop = new Error('x');
    loop.cause = loop;
    expect(isTransient(loop, { at: 'handler', failure: { error: loop } })).toBe(false);
  });

  it('khoảng chờ tăng theo thời gian gián đoạn tới trần, về mức đầu khi có message qua được', () => {
    const wait = new OutageWait();
    // The messages of one prefetch fail together: same wait.
    expect([0, 0, 0, 500, 1_000, 2_000, 4_000, 8_000, 16_000, 60_000].map((at) => wait.next(at)))
      .toEqual([500, 500, 500, 500, 1_000, 2_000, 4_000, 8_000, 10_000, 10_000]);
    wait.end();
    expect(wait.next(70_000)).toBe(500);
  });
});
