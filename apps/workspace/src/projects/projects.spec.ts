// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// 11 operation công khai của project và Research Context (PID-00044 S02–S04) trên ứng dụng thật, PostgreSQL thật (cần
// Docker), nối bằng vai trò thật của service. Đồng hồ giả (H4). Mỗi test dùng tài khoản riêng.

import { randomUUID } from 'node:crypto';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversation, pendingAction, researchContextVersion, researchProject } from '../db/schema';
import { type ProjectsApp, startProjectsApp } from './projects.testkit';

const idempotency = (key: string = randomUUID()) => ({ 'idempotency-key': key });
const body = (extra: Record<string, unknown> = {}) => ({ name: 'A', context: { researchQuestion: 'Q' }, ...extra });

describe('project của workspace (PID-00044)', () => {
  let t: ProjectsApp;

  beforeAll(async () => {
    t = await startProjectsApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  /** Số dòng của tài khoản ở các bảng mà createProject ghi. */
  const rowCounts = async (accountId: string) => {
    const [row] = await t.admin<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM app.research_project WHERE account_id = $1) AS projects,
              (SELECT count(*)::int FROM app.research_context_version WHERE account_id = $1) AS contexts,
              (SELECT count(*)::int FROM app.conversation WHERE account_id = $1) AS conversations,
              (SELECT count(*)::int FROM app.outbox WHERE account_id = $1) AS outbox,
              (SELECT count(*)::int FROM app.idempotency_key WHERE account_id = $1) AS keys`,
      [accountId],
    );
    return row;
  };
  const NOTHING = { projects: 0, contexts: 0, conversations: 0, outbox: 0, keys: 0 };

  it('khai báo Drizzle khớp cột của DDL (S01)', async () => {
    for (const table of [researchProject, researchContextVersion, conversation, pendingAction]) {
      const { name, columns } = getTableConfig(table);
      const actual = await t.admin<{ column_name: string; type: string; not_null: boolean }>(
        `SELECT a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null
         FROM pg_attribute a WHERE a.attrelid = ('app.' || $1)::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
        [name],
      );
      const byName = new Map(actual.map((column) => [column.column_name, column]));
      for (const column of columns) {
        expect(byName.get(column.name), `${name}.${column.name}`).toEqual({
          column_name: column.name, type: column.getSQLType(), not_null: column.notNull,
        });
      }
      // pending_action chỉ khai cột để đếm (H2); ba bảng kia khai đủ.
      if (table !== pendingAction) expect(columns.length, name).toBe(actual.length);
    }
  });

  describe('S02 — tạo, xem, sửa', () => {
    it('tạo project (PROJ-CRUD-001-AC01, EC22)', async () => {
      const accountId = randomUUID();
      const actor = { type: 'researcher', accountId };
      const response = await t.call('POST', '/projects', {
        token: await t.researcher(accountId),
        headers: idempotency(),
        body: {
          name: 'Học máy', shortDescription: 'Mô tả', agentResponseLanguage: 'vi',
          context: { researchQuestion: 'Câu hỏi?', keywords: ['a', 'b'], objectives: ['o'], outputType: 'thesis' },
        },
      });
      expect(response.status).toBe(201);
      const project = response.body;
      expect(response.headers.location).toBe(`/api/v1/projects/${project.id}`);
      expect(response.headers.etag).toBe('"1"');
      expect(project).toEqual({
        id: project.id, accountId, name: 'Học máy', shortDescription: 'Mô tả', agentResponseLanguage: 'vi', status: 'Active',
        currentContextVersionId: expect.any(String), rowVersion: 1, createdBy: actor,
        createdAt: t.clock.now.toISOString(), lastActivityAt: t.clock.now.toISOString(),
      });

      const contexts = await t.admin('SELECT * FROM app.research_context_version WHERE account_id = $1', [accountId]);
      expect(contexts).toHaveLength(1);
      expect(contexts[0]).toMatchObject({
        id: project.currentContextVersionId, project_id: project.id, version_number: 1, research_question: 'Câu hỏi?',
        keywords: ['a', 'b'], objectives: ['o'], output_type: 'thesis', confirmed_by: actor, source_message_id: null,
      });
      const conversations = await t.admin('SELECT scope, project_id FROM app.conversation WHERE account_id = $1', [accountId]);
      expect(conversations).toEqual([{ scope: 'project', project_id: project.id }]);

      const events = await t.events(accountId);
      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({
        type: 'project.lifecycle_changed', producer: 'workspace', accountId, projectId: project.id, actor,
        aggregate: { type: 'research_project', id: project.id, version: 1 },
      });
      expect(events[0]?.data).toEqual({ change: 'created', status: 'Active' });
      expect(events[1]).toMatchObject({
        type: 'research_context.versioned', projectId: project.id,
        aggregate: { type: 'research_context_version', id: project.currentContextVersionId, version: 1 },
      });
      expect(events[1]?.data).toEqual({ contextVersionId: project.currentContextVersionId, versionNumber: 1 });

      const audits = await t.audits(accountId);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: 'research_project.created', actor, projectId: project.id, objectType: 'research_project', objectId: project.id,
        objectVersion: 1, toState: 'Active',
      });
    });

    it('thiếu câu hỏi nghiên cứu (PROJ-CRUD-001-AC02, EC09)', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      const create = (payload: unknown) => t.call('POST', '/projects', { token, headers: idempotency(), body: payload });

      const missing = await create({ name: 'A', context: {} });
      expect(missing.status).toBe(400);
      expect(missing.headers['content-type']).toContain('application/problem+json');
      expect(missing.body).toMatchObject({
        code: 'validation_failed', errors: [{ field: 'context.researchQuestion', code: 'required' }],
      });

      const cases: [unknown, string, string][] = [
        [body({ context: { researchQuestion: '' } }), 'context.researchQuestion', 'too_small'],
        [body({ name: '' }), 'name', 'too_small'],
        [body({ name: 'x'.repeat(201) }), 'name', 'too_big'],
        [body({ shortDescription: 'x'.repeat(1001) }), 'shortDescription', 'too_big'],
        [body({ context: { researchQuestion: 'Q', outputType: 'poster' } }), 'context.outputType', 'invalid_value'],
        [body({ agentResponseLanguage: 'fr' }), 'agentResponseLanguage', 'invalid_value'],
        // PostgreSQL không lưu được ký tự NUL: 400, không phải 500.
        [body({ name: `a${String.fromCharCode(0)}b` }), 'name', 'invalid_value'],
        [{ name: 'A' }, 'context', 'required'],
      ];
      for (const [payload, field, code] of cases) {
        const response = await create(payload);
        expect(response.status, field).toBe(400);
        expect(response.body, field).toMatchObject({ code: 'validation_failed', errors: [{ field, code }] });
      }
      expect(await rowCounts(accountId)).toEqual(NOTHING);
    });

    it('độ dài tính theo ký tự Unicode như hợp đồng và DDL (EC09)', async () => {
      const name = '𝄞'.repeat(200);
      const project = await t.createProject(randomUUID(), { name });
      expect(project.name).toBe(name);
    });

    it('đọc lại sau khi tạo (PROJ-CRUD-001-AC03)', async () => {
      const accountId = randomUUID();
      const context = {
        researchQuestion: 'Câu hỏi?', objectives: ['o1', 'o2'], domain: 'CS', keywords: ['k"1', 'k,2'], scope: 'VN', constraints: ['c'],
        outputType: 'article', manuscriptLanguage: 'en', citationStyle: 'plainnat',
      };
      const created = await t.createProject(accountId, { name: 'Đọc lại', context });

      const token = await t.researcher(accountId);
      const read = await t.call('GET', `/projects/${created.id}`, { token });
      expect(read.status).toBe(200);
      expect(read.headers.etag).toBe('"1"');
      expect(read.body).toEqual({ ...created, summary: { openPendingActions: 0, activeWorkflows: 0 } });

      const version = await t.call('GET', `/projects/${created.id}/context-versions/${created.currentContextVersionId}`, { token });
      expect(version.status).toBe(200);
      expect(version.body).toEqual({
        id: created.currentContextVersionId, accountId, projectId: created.id, versionNumber: 1, rowVersion: 1, ...context,
        confirmedBy: { type: 'researcher', accountId }, createdBy: { type: 'researcher', accountId },
        createdAt: created.createdAt,
      });
    });

    it('summary đếm Pending Action Open và Workflow hoạt động của đúng project (H2)', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId);
      const other = await t.createProject(accountId);
      const insert = (projectId: string, status: string) =>
        t.admin(
          `INSERT INTO app.pending_action (account_id, project_id, kind, object_type, object_id, status, created_by)
           VALUES ($1, $2, 'task_review', 'task', $3, $4, '{"type":"system","component":"test"}')`,
          [accountId, projectId, randomUUID(), status],
        );
      for (const status of ['Open', 'Open', 'Resolved', 'Expired']) await insert(project.id, status);
      await insert(other.id, 'Open');
      t.activeWorkflows.set(project.id, 3);
      const read = await t.call('GET', `/projects/${project.id}`, { token: await t.researcher(accountId) });
      expect(read.body.summary).toEqual({ openPendingActions: 2, activeWorkflows: 3 });
    });

    it('token agent không tạo được project (PROJ-CRUD-001-AC04, EC11)', async () => {
      const accountId = randomUUID();
      for (const token of [await t.agent(accountId), await t.system('gateway', accountId), await t.system('planning', accountId)]) {
        const response = await t.call('POST', '/projects', { token, headers: idempotency(), body: body() });
        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: 'caller_not_allowed' });
      }
      expect((await t.call('POST', '/projects', { headers: idempotency(), body: body() })).status).toBe(401);
      expect(await rowCounts(accountId)).toEqual(NOTHING);
    });

    it('đổi tên ghi audit (PROJ-CRUD-002-AC01, EC17)', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId, { name: 'Tên A', shortDescription: 'Giữ nguyên' });
      const token = await t.researcher(accountId);
      const updated = await t.call('PATCH', `/projects/${project.id}`, { token, headers: { 'if-match': '"1"' }, body: { name: 'Tên B' } });
      expect(updated.status).toBe(200);
      expect(updated.headers.etag).toBe('"2"');
      expect(updated.body).toMatchObject({
        name: 'Tên B', shortDescription: 'Giữ nguyên', rowVersion: 2, updatedBy: { type: 'researcher', accountId },
      });
      const audits = (await t.audits(accountId)).filter((event) => event.action === 'research_project.updated');
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ projectId: project.id, objectId: project.id, objectVersion: 2 });
      expect(audits[0]?.summary).toContain('Tên A');
      expect(audits[0]?.summary).toContain('Tên B');
      // Hợp đồng không có sự kiện cho lệnh sửa.
      expect(await t.events(accountId)).toHaveLength(2);

      for (const payload of [{}, { status: 'Archived' }, { name: '' }, { name: null }]) {
        const bad = await t.call('PATCH', `/projects/${project.id}`, { token, headers: { 'if-match': '"2"' }, body: payload });
        expect(bad.status, JSON.stringify(payload)).toBe(400);
      }
    });

    it('sửa project Archived (PROJ-CRUD-002-AC02, PID-00044-AC01, EC02)', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId);
      await t.forceArchive(project.id);
      const before = await t.outbox(accountId);
      const token = await t.researcher(accountId);
      const response = await t.call('PATCH', `/projects/${project.id}`, { token, headers: { 'if-match': '"2"' }, body: { name: 'B' } });
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'project_archived' });
      expect((await t.call('GET', `/projects/${project.id}`, { token })).body).toMatchObject({ rowVersion: 2, name: project.name });
      expect(await t.outbox(accountId)).toEqual(before);
    });

    it('project của tài khoản khác (NFR-ISOL-001-AC01, EC12)', async () => {
      const owner = randomUUID();
      const project = await t.createProject(owner);
      const token = await t.researcher(randomUUID());
      const withoutId = (problem: Record<string, unknown>) => ({ ...problem, correlationId: undefined });
      const foreign = await t.call('GET', `/projects/${project.id}`, { token });
      const missing = await t.call('GET', `/projects/${randomUUID()}`, { token });
      expect(foreign.status).toBe(404);
      expect(foreign.body).toMatchObject({ code: 'not_found' });
      expect(withoutId(foreign.body)).toEqual(withoutId(missing.body));
      expect((await t.call('GET', '/projects/khong-phai-uuid', { token })).status).toBe(404);

      const patch = await t.call('PATCH', `/projects/${project.id}`, { token, headers: { 'if-match': '"1"' }, body: { name: 'B' } });
      expect(patch.status).toBe(404);
      const version = await t.call('GET', `/projects/${project.id}/context-versions/${project.currentContextVersionId}`, { token });
      expect(version.status).toBe(404);
      expect((await t.call('GET', '/projects', { token })).body.items).toEqual([]);
    });

    it('Idempotency-Key lặp (DATA-IDEMP-001-AC01, EC07)', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      const key = randomUUID();
      const create = (payload: unknown, headers: Record<string, string> = idempotency(key)) =>
        t.call('POST', '/projects', { token, headers, body: payload });
      const first = await create(body());
      const second = await create(body());
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect([second.headers.location, second.headers.etag]).toEqual([first.headers.location, first.headers.etag]);
      expect(await rowCounts(accountId)).toEqual({ projects: 1, contexts: 1, conversations: 1, outbox: 3, keys: 1 });

      const reused = await create(body({ name: 'B' }));
      expect(reused.status).toBe(422);
      expect(reused.body).toMatchObject({ code: 'idempotency_key_reused' });
      const missing = await create(body(), {});
      expect(missing.status).toBe(400);
      expect(missing.body).toMatchObject({ code: 'validation_failed', errors: [{ field: 'Idempotency-Key', code: 'required' }] });
      expect(await rowCounts(accountId)).toMatchObject({ projects: 1 });
    });

    it('If-Match lệch (EC01)', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId);
      const token = await t.researcher(accountId);
      const stale = await t.call('PATCH', `/projects/${project.id}`, { token, headers: { 'if-match': '"9"' }, body: { name: 'B' } });
      expect(stale.status).toBe(412);
      expect(stale.body).toMatchObject({ code: 'precondition_failed' });
      expect((await t.call('GET', `/projects/${project.id}`, { token })).body).toMatchObject({ rowVersion: 1, name: project.name });
    });

    // Lệch câu chữ hồ sơ (EC01 ghi 400), theo hợp đồng responses.yaml#/PreconditionRequired; chờ PO xác nhận (report.md mục 6).
    it('thiếu If-Match trả 428 (EC01)', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId);
      const token = await t.researcher(accountId);
      const response = await t.call('PATCH', `/projects/${project.id}`, { token, body: { name: 'B' } });
      expect(response.status).toBe(428);
      expect(response.body).toMatchObject({ code: 'precondition_required' });
      expect((await t.call('GET', `/projects/${project.id}`, { token })).body).toMatchObject({ rowVersion: 1 });
    });

    it('tên trùng (EC10)', async () => {
      const accountId = randomUUID();
      const first = await t.createProject(accountId, { name: 'Trùng' });
      const second = await t.createProject(accountId, { name: 'Trùng' });
      expect(second.id).not.toBe(first.id);
    });

    it('rollback khi lỗi (EC09, EC16)', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      // Audit Event là dòng ghi cuối: làm nó hỏng thì mọi dòng trước phải mất theo.
      await t.admin("ALTER TABLE app.outbox ADD CONSTRAINT fail_audit CHECK (kind <> 'audit') NOT VALID");
      try {
        const response = await t.call('POST', '/projects', { token, headers: idempotency(), body: body() });
        expect(response.status).toBe(500);
        expect(await rowCounts(accountId)).toEqual(NOTHING);
      } finally {
        await t.admin('ALTER TABLE app.outbox DROP CONSTRAINT fail_audit');
      }
    });

    it('lastActivityAt sau lệnh ghi (EC21)', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      const project = await t.createProject(accountId);
      const createdAt = t.clock.now;
      const read = async () => (await t.call('GET', `/projects/${project.id}`, { token })).body.lastActivityAt;
      t.clock.now = new Date(createdAt.getTime() + 60_000);
      expect(await read()).toBe(createdAt.toISOString());
      await t.call('PATCH', `/projects/${project.id}`, { token, headers: { 'if-match': '"9"' }, body: { name: 'B' } });
      expect(await read()).toBe(createdAt.toISOString());
      await t.call('PATCH', `/projects/${project.id}`, { token, headers: { 'if-match': '"1"' }, body: { name: 'B' } });
      expect(await read()).toBe(t.clock.now.toISOString());
    });

    it('danh sách: lọc, sắp, phân trang', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      const start = t.clock.now.getTime();
      const ids: Record<string, string> = {};
      for (const [index, name] of ['b', 'c', 'a', 'a'].entries()) {
        t.clock.now = new Date(start + (index + 1) * 1000);
        ids[`${name}${index}`] = (await t.createProject(accountId, { name })).id;
      }
      await t.forceArchive(ids['c1'] as string);
      const list = async (query: string) => (await t.call('GET', `/projects${query}`, { token })).body;
      const idsOf = (page: { items: { id: string }[] }) => page.items.map((item) => item.id);

      expect(await list('')).toMatchObject({ nextCursor: null });
      expect(idsOf(await list(''))).toEqual([ids['a3'], ids['a2'], ids['c1'], ids['b0']]);
      expect(idsOf(await list('?status=Active'))).toEqual([ids['a3'], ids['a2'], ids['b0']]);
      expect(idsOf(await list('?status=Archived'))).toEqual([ids['c1']]);
      expect(idsOf(await list('?sort=createdAt'))).toEqual([ids['a3'], ids['a2'], ids['c1'], ids['b0']]);
      const byName = idsOf(await list('?sort=name'));
      expect(byName).toEqual([ids['a2'], ids['a3'], ids['b0'], ids['c1']]);

      for (const [sort, expected] of [['name', byName], ['lastActivityAt', idsOf(await list(''))]] as const) {
        const seen: string[] = [];
        let cursor: string | null = '';
        while (cursor !== null) {
          const page: { items: { id: string }[]; nextCursor: string | null } = await list(
            `?sort=${sort}&limit=1${cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
          );
          expect(page.items).toHaveLength(1);
          seen.push(...idsOf(page));
          cursor = page.nextCursor;
        }
        expect(seen, sort).toEqual(expected);
      }

      const nameCursor = encodeURIComponent((await list('?sort=name&limit=1')).nextCursor);
      for (const [query, field] of [
        ['?limit=0', 'limit'], ['?limit=201', 'limit'], ['?limit=x', 'limit'], ['?sort=status', 'sort'], ['?status=Open', 'status'],
        ['?cursor=abc', 'cursor'], [`?sort=createdAt&cursor=${nameCursor}`, 'cursor'],
      ] as const) {
        const response = await t.call('GET', `/projects${query}`, { token });
        expect(response.status, query).toBe(400);
        expect(response.body.errors[0].field, query).toBe(field);
      }
    });
  });
});
