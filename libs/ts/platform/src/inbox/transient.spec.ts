// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { isInfrastructureOutage, OutageWait } from './transient';

const coded = (code: string, severity?: string) => Object.assign(new Error('x'), { code, severity });
const wrapped = (cause: Error) => new DrizzleQueryError('insert into app.inbox', [], cause);

describe('lỗi hạ tầng tạm thời của consumer (PID-00002 Lần 7)', () => {
  it.each(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN', '08000', '08003', '08006', '57P01', '57P02', '57P03', '53300'])(
    '%s là tạm thời, cả khi Drizzle bọc', (code) => {
      expect(isInfrastructureOutage(coded(code))).toBe(true);
      expect(isInfrastructureOutage(wrapped(coded(code)))).toBe(true);
      expect(isInfrastructureOutage(new Error('handler', { cause: wrapped(coded(code)) }))).toBe(true);
    });

  it.each([
    'Connection terminated unexpectedly',
    'Connection terminated due to connection timeout',
    'Client has encountered a connection error and is not queryable',
    'timeout exceeded when trying to connect',
  ])('lỗi không mã của pg: %s', (message) => {
    expect(isInfrastructureOutage(wrapped(new Error(message)))).toBe(true);
  });

  it.each(['40001', '40P01', '23505', '22P05', '42501', '57014', 'ENOENT', 'ENOTFOUND'])('%s là lỗi của handler', (code) => {
    expect(isInfrastructureOutage(wrapped(coded(code)))).toBe(false);
  });

  it('08P01: sai số tham số (ERROR) là lỗi của handler, kết nối bị đóng (FATAL) là tạm thời', () => {
    expect(isInfrastructureOutage(coded('08P01', 'ERROR'))).toBe(false);
    expect(isInfrastructureOutage(coded('08P01', 'FATAL'))).toBe(true);
  });

  it('lỗi không nhận diện được là lỗi của handler; chuỗi cause vòng không treo', () => {
    const cycle = new Error('a');
    cycle.cause = new Error('b', { cause: cycle });
    for (const error of [new Error('connection'), cycle, 'ECONNREFUSED', undefined, null]) expect(isInfrastructureOutage(error)).toBe(false);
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
