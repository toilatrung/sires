// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Quy tắc miền của project và Research Context (PID-00044 S01; EC02, EC03, EC05, EC06, EC20). Không cần database;
// thời điểm hiện tại là tham số (H4).

import { InvalidTransitionError } from '@sires/platform';
import { describe, expect, it } from 'vitest';
import {
  archiveProject,
  assertProjectWritable,
  changedContextFields,
  nextVersionNumber,
  normalizeContext,
  ProjectArchivedError,
  type ProjectLifecycle,
  restoreProject,
  RestoreWindowExpiredError,
  softDeleteProject,
  unarchiveProject,
} from './project-rules';

const DAY_MS = 24 * 60 * 60 * 1000;
const T0 = new Date('2026-12-01T08:00:00.000Z');
const after = (days: number, ms = 0) => new Date(T0.getTime() + days * DAY_MS + ms);

const active: ProjectLifecycle = { status: 'Active', archivedAt: null, deletedAt: null, purgeAfter: null, statusBeforeDeletion: null };
const archived: ProjectLifecycle = { ...active, status: 'Archived', archivedAt: after(-3) };

function thrownBy(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error('không ném lỗi');
}

describe('quy tắc project (PID-00044 S01)', () => {
  it('chuyển trạng thái hợp lệ và sai (EC03)', () => {
    expect(archiveProject(active, T0)).toEqual({ ...active, status: 'Archived', archivedAt: T0 });
    expect(unarchiveProject(archived)).toEqual(active);

    for (const [work, currentState] of [
      [() => archiveProject(archived, T0), 'Archived'],
      [() => unarchiveProject(active), 'Active'],
      [() => restoreProject(active, T0), 'Active'],
      [() => restoreProject(archived, T0), 'Archived'],
    ] as const) {
      const error = thrownBy(work);
      expect(error).toBeInstanceOf(InvalidTransitionError);
      expect(error).toMatchObject({ code: 'invalid_transition', currentState });
    }
  });

  it('khôi phục trong và quá hạn 30 ngày (EC05)', () => {
    const deleted = softDeleteProject(active, T0);
    expect(deleted).toEqual({ ...active, deletedAt: T0, purgeAfter: after(30), statusBeforeDeletion: 'Active' });

    expect(restoreProject(deleted, T0)).toEqual(active);
    expect(restoreProject(deleted, after(30, -1))).toEqual(active);
    for (const now of [after(30), after(31)]) {
      const error = thrownBy(() => restoreProject(deleted, now));
      expect(error).toBeInstanceOf(RestoreWindowExpiredError);
      expect(error).toMatchObject({ code: 'restore_window_expired' });
    }
  });

  it('xóa từ Archived rồi khôi phục về Archived (EC06)', () => {
    const deleted = softDeleteProject(archived, T0);
    expect(deleted).toMatchObject({ status: 'Archived', statusBeforeDeletion: 'Archived' });
    expect(restoreProject(deleted, after(5))).toEqual(archived);
  });

  it('project Archived không nhận lệnh ghi (EC02)', () => {
    expect(() => assertProjectWritable(active)).not.toThrow();
    const error = thrownBy(() => assertProjectWritable(archived));
    expect(error).toBeInstanceOf(ProjectArchivedError);
    expect(error).toMatchObject({ code: 'project_archived', currentState: 'Archived' });
  });

  it('version kế tiếp và changedFields (EC20)', () => {
    expect(nextVersionNumber(1)).toBe(2);
    expect(nextVersionNumber(7)).toBe(8);

    const current = normalizeContext({ researchQuestion: 'Q', keywords: ['a', 'b'], outputType: 'article' });
    expect(current).toEqual({
      researchQuestion: 'Q', objectives: [], domain: null, keywords: ['a', 'b'], scope: null, constraints: [],
      outputType: 'article', manuscriptLanguage: null, citationStyle: null,
    });
    const changed = (input: Parameters<typeof normalizeContext>[0]) => changedContextFields(current, normalizeContext(input));
    const same = { researchQuestion: 'Q', keywords: ['a', 'b'], outputType: 'article' } as const;
    expect(changed({ ...same, keywords: ['a', 'b'], objectives: [] })).toEqual([]);
    // Mảng so theo thứ tự phần tử; trường bỏ trống so với bản đang có giá trị cũng là thay đổi.
    expect(changed({ ...same, keywords: ['b', 'a'] })).toEqual(['keywords']);
    expect(changed({ researchQuestion: 'Q2', keywords: ['a'], scope: 'VN' })).toEqual(['researchQuestion', 'keywords', 'scope', 'outputType']);
  });
});
