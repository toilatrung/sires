// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// 11 operation công khai của project và Research Context (PID-00044 S02–S04) trên ứng dụng thật, PostgreSQL thật (cần
// Docker), nối bằng vai trò thật của service. Đồng hồ giả (H4). Mỗi test dùng tài khoản riêng.

import { randomUUID } from 'node:crypto';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversation, pendingAction, researchContextVersion, researchProject, workflowState } from '../db/schema';
import { DAY_MS, type ProjectsApp, startProjectsApp } from './projects.testkit';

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
    for (const table of [researchProject, researchContextVersion, conversation, pendingAction, workflowState]) {
      const { schema, name, columns } = getTableConfig(table);
      const actual = await t.admin<{ column_name: string; type: string; not_null: boolean }>(
        `SELECT a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null
         FROM pg_attribute a WHERE a.attrelid = ($1 || '.' || $2)::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
        [schema, name],
      );
      const byName = new Map(actual.map((column) => [column.column_name, column]));
      for (const column of columns) {
        expect(byName.get(column.name), `${name}.${column.name}`).toEqual({
          column_name: column.name, type: column.getSQLType(), not_null: column.notNull,
        });
      }
      // pending_action chỉ khai cột để đếm (H2); các bảng kia khai đủ.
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

  describe('S03 — lưu trữ, mở lại, xóa mềm, khôi phục', () => {
    type Action = 'archive' | 'unarchive' | 'delete' | 'restore';

    /** Gọi một lệnh vòng đời; archive và delete có Idempotency-Key. */
    const run = (action: Action, projectId: string, token: string, headers: Record<string, string> = idempotency()) =>
      action === 'delete'
        ? t.call('DELETE', `/projects/${projectId}`, { token, headers })
        : t.call('POST', `/projects/${projectId}/${action}`, { token, headers: action === 'archive' ? headers : {} });

    const setup = async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId);
      return { accountId, project, id: project.id, token: await t.researcher(accountId) };
    };

    const changes = async (accountId: string) =>
      (await t.events(accountId)).filter((event) => event.type === 'project.lifecycle_changed').map((event) => event.data['change']);

    const list = async (token: string, query = '') =>
      (await t.call('GET', `/projects${query}`, { token })).body.items as Record<string, unknown>[];

    /** Dữ liệu cấp project của workspace: mọi Research Context và Conversation. */
    const contents = async (projectId: string) => ({
      contexts: await t.admin('SELECT * FROM app.research_context_version WHERE project_id = $1 ORDER BY version_number', [projectId]),
      conversations: await t.admin('SELECT * FROM app.conversation WHERE project_id = $1', [projectId]),
    });

    const advance = (ms: number) => {
      t.clock.now = new Date(t.clock.now.getTime() + ms);
    };

    it('mở lại project Archived (PID-00044-AC01)', async () => {
      const { accountId, id, token } = await setup();
      const archived = await run('archive', id, token);
      expect(archived.status).toBe(200);
      expect(archived.body).toMatchObject({ status: 'Archived', archivedAt: t.clock.now.toISOString(), rowVersion: 2 });
      const reopened = await run('unarchive', id, token);
      expect(reopened.status).toBe(200);
      expect(reopened.body).toMatchObject({ status: 'Active', rowVersion: 3 });
      expect(reopened.body).not.toHaveProperty('archivedAt');
      const edited = await t.call('PATCH', `/projects/${id}`, { token, headers: { 'if-match': '"3"' }, body: { name: 'B' } });
      expect(edited.status).toBe(200);

      const rows = (await t.outbox(accountId)).filter((row) => row.payload.type === 'project.lifecycle_changed');
      expect(rows.map((row) => [row.routing_key, row.payload.aggregate?.version, row.payload.data])).toEqual([
        ['project.lifecycle_changed.created', 1, { change: 'created', status: 'Active' }],
        ['project.lifecycle_changed.archived', 2, { change: 'archived', status: 'Archived' }],
        ['project.lifecycle_changed.unarchived', 3, { change: 'unarchived', status: 'Active' }],
      ]);
      const audits = await t.audits(accountId);
      expect(audits.find((event) => event.action === 'research_project.archived')).toMatchObject({
        projectId: id, apr: 'APR-08', fromState: 'Active', toState: 'Archived', objectVersion: 2,
      });
      expect(audits.find((event) => event.action === 'research_project.unarchived')).toMatchObject({
        projectId: id, fromState: 'Archived', toState: 'Active', objectVersion: 3,
      });
    });

    it('khôi phục quá hạn và trong hạn (PID-00044-AC02, DATA-STATE-001-AC03, EC05, EC06)', async () => {
      const { accountId, id, token } = await setup();
      await run('archive', id, token);
      await run('delete', id, token);
      advance(5 * DAY_MS);
      const restored = await run('restore', id, token);
      expect(restored.status).toBe(200);
      expect(restored.body).toMatchObject({ status: 'Archived', rowVersion: 4 });
      for (const field of ['deletedAt', 'purgeAfter', 'statusBeforeDeletion']) expect(restored.body).not.toHaveProperty(field);

      await run('delete', id, token);
      advance(31 * DAY_MS);
      const before = await t.outbox(accountId);
      const expired = await run('restore', id, token);
      expect(expired.status).toBe(409);
      expect(expired.body).toMatchObject({ code: 'restore_window_expired' });
      expect(await t.outbox(accountId)).toEqual(before);
      const [row] = await t.admin('SELECT deleted_at IS NOT NULL AS deleted FROM app.research_project WHERE id = $1', [id]);
      expect(row).toEqual({ deleted: true });
      expect(await list(token, '?status=deleted')).toEqual([]);
    });

    it('đúng mốc purgeAfter là hết hạn (EC05)', async () => {
      const { id, token } = await setup();
      await run('delete', id, token);
      advance(30 * DAY_MS);
      expect(await list(token, '?status=deleted')).toEqual([]);
      expect((await run('restore', id, token)).body).toMatchObject({ code: 'restore_window_expired' });
    });

    it('xóa mềm ẩn project (PROJ-CRUD-003-AC05, EC04)', async () => {
      const { accountId, project, id, token } = await setup();
      const deletedAt = t.clock.now.toISOString();
      const purgeAfter = new Date(t.clock.now.getTime() + 30 * DAY_MS).toISOString();
      const deleted = await run('delete', id, token);
      expect(deleted.status).toBe(200);
      const marks = { id, status: 'Active', deletedAt, purgeAfter, statusBeforeDeletion: 'Active' };
      expect(deleted.body).toMatchObject(marks);
      const event = (await t.events(accountId)).at(-1);
      expect(event?.data).toEqual({ change: 'deleted', status: 'Active', purgeAfter });

      expect(await list(token)).toEqual([]);
      expect(await list(token, '?status=Active')).toEqual([]);
      const trash = await list(token, '?status=deleted');
      expect(trash).toHaveLength(1);
      expect(trash[0]).toMatchObject(marks);

      const before = await t.outbox(accountId);
      const responses = [
        await t.call('GET', `/projects/${id}`, { token }),
        await t.call('PATCH', `/projects/${id}`, { token, headers: { 'if-match': '"2"' }, body: { name: 'B' } }),
        await t.call('GET', `/projects/${id}/context-versions/${project.currentContextVersionId}`, { token }),
        await run('archive', id, token),
        await run('unarchive', id, token),
        await run('delete', id, token),
      ];
      expect(responses.map((response) => [response.status, response.body.code])).toEqual(responses.map(() => [404, 'not_found']));
      expect(await t.outbox(accountId)).toEqual(before);
    });

    it('khôi phục sau 10 ngày (PROJ-CRUD-003-AC06)', async () => {
      const { accountId, id, token } = await setup();
      const before = await contents(id);
      expect([before.contexts.length, before.conversations.length]).toEqual([1, 1]);
      await run('delete', id, token);
      advance(10 * DAY_MS);
      const restored = await run('restore', id, token);
      expect(restored.body).toMatchObject({ status: 'Active', lastActivityAt: t.clock.now.toISOString() });
      for (const field of ['deletedAt', 'purgeAfter', 'statusBeforeDeletion']) expect(restored.body).not.toHaveProperty(field);
      expect(await contents(id)).toEqual(before);
      expect((await list(token)).map((item) => item['id'])).toEqual([id]);
      expect(await changes(accountId)).toEqual(['created', 'deleted', 'restored']);
      expect((await t.events(accountId)).at(-1)?.data).toEqual({ change: 'restored', status: 'Active' });
    });

    it('khôi phục ngay sau khi xóa (NFR-RET-002-AC01)', async () => {
      const { project, id, token } = await setup();
      const v2 = await t.call('POST', `/projects/${id}/context-versions`, { token, headers: idempotency(), body: { researchQuestion: 'Q2' } });
      expect(v2.status).toBe(201);
      const before = await contents(id);
      expect([before.contexts.length, before.conversations.length]).toEqual([2, 1]);
      await run('delete', id, token);
      expect((await run('restore', id, token)).status).toBe(200);
      const read = await t.call('GET', `/projects/${id}`, { token });
      expect(read.body).toMatchObject({ name: project.name, status: 'Active', currentContextVersionId: v2.body.id });
      expect(await contents(id)).toEqual(before);
    });

    it('chuyển sai trạng thái (EC03)', async () => {
      const { accountId, id, token } = await setup();
      for (const action of ['unarchive', 'restore'] as const) {
        const response = await run(action, id, token);
        expect(response.status, action).toBe(409);
        expect(response.body, action).toMatchObject({ code: 'invalid_transition', currentState: 'Active' });
      }
      await run('archive', id, token);
      const again = await run('archive', id, token);
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: 'invalid_transition', currentState: 'Archived' });
      expect(await changes(accountId)).toEqual(['created', 'archived']);
    });

    it('token không phải Researcher qua gateway (EC11)', async () => {
      const { accountId, id } = await setup();
      for (const token of [await t.agent(accountId, id), await t.system('gateway', accountId), await t.system('planning', accountId)]) {
        for (const action of ['unarchive', 'restore'] as const) {
          const response = await run(action, id, token);
          expect([response.status, response.body.code], action).toEqual([403, 'caller_not_allowed']);
        }
      }
      expect(await changes(accountId)).toEqual(['created']);
    });

    // Lệch câu chữ hồ sơ (EC11 ghi 403), theo guard @ApprovalEndpoint của platform; chờ PO xác nhận (report.md mục 6).
    it('lưu trữ và xóa với token không phải Researcher qua gateway trả 401 (EC11)', async () => {
      const { accountId, id } = await setup();
      for (const token of [await t.agent(accountId, id), await t.system('gateway', accountId), await t.system('planning', accountId)]) {
        for (const action of ['archive', 'delete'] as const) {
          const response = await run(action, id, token);
          expect([response.status, response.body.code], action).toEqual([401, 'invalid_service_token']);
        }
      }
      expect(await changes(accountId)).toEqual(['created']);
    });

    it('lệnh vòng đời trên project của tài khoản khác (EC12)', async () => {
      const { accountId, id } = await setup();
      const stranger = await t.researcher(randomUUID());
      for (const action of ['archive', 'unarchive', 'delete', 'restore'] as const) {
        expect((await run(action, id, stranger)).status, action).toBe(404);
      }
      expect(await changes(accountId)).toEqual(['created']);
    });

    it('Idempotency-Key của lưu trữ và xóa (EC07)', async () => {
      for (const action of ['archive', 'delete'] as const) {
        const { accountId, id, token } = await setup();
        const other = await t.createProject(accountId);
        const headers = idempotency();
        const first = await run(action, id, token, headers);
        const second = await run(action, id, token, headers);
        expect([second.status, second.body], action).toEqual([200, first.body]);
        expect(await changes(accountId), action).toEqual(['created', 'created', `${action}d`]);
        const reused = await run(action, other.id, token, headers);
        expect([reused.status, reused.body.code], action).toEqual([422, 'idempotency_key_reused']);
        const missing = await run(action, other.id, token, {});
        expect([missing.status, missing.body.code], action).toEqual([400, 'validation_failed']);
      }
    });

    it('lặp mở lại và khôi phục (EC08)', async () => {
      const { accountId, id, token } = await setup();
      for (const [first, second] of [['archive', 'unarchive'], ['delete', 'restore']] as const) {
        await run(first, id, token);
        expect((await run(second, id, token)).status, second).toBe(200);
        const again = await run(second, id, token);
        expect([again.status, again.body.code], second).toEqual([409, 'invalid_transition']);
      }
      expect(await changes(accountId)).toEqual(['created', 'archived', 'unarchived', 'deleted', 'restored']);
    });

    it('audit xóa và khôi phục cấp tài khoản (EC17)', async () => {
      const { accountId, id, token } = await setup();
      await run('delete', id, token);
      await run('restore', id, token);
      const audits = (await t.audits(accountId)).slice(1);
      expect(audits.map((event) => event.action)).toEqual(['research_project.deleted', 'research_project.restored']);
      for (const event of audits) {
        expect(event).toMatchObject({ accountId, objectId: id, actor: { type: 'researcher', accountId } });
        expect(event.projectId ?? null).toBeNull();
      }
      expect(audits[0]).toMatchObject({ apr: 'APR-08' });
    });

    it('hook vòng đời được gọi (H3)', async () => {
      const { accountId, id, token } = await setup();
      const calls = () => t.hook.calls.filter((call) => call.projectId === id).map((call) => [call.change, call.rowVersion]);
      for (const action of ['archive', 'unarchive', 'delete', 'restore'] as const) await run(action, id, token);
      const expected = [['archived', 2], ['unarchived', 3], ['deleted', 4], ['restored', 5]];
      expect(calls()).toEqual(expected);
      await run('restore', id, token);
      await run('unarchive', id, token);
      t.activeWorkflows.set(id, 1);
      await run('archive', id, token);
      t.activeWorkflows.delete(id);
      expect(calls()).toEqual(expected);

      // Cùng giao dịch: hook lỗi thì lệnh rollback.
      const before = await t.outbox(accountId);
      t.hook.fail = true;
      try {
        expect((await run('archive', id, token)).status).toBe(500);
      } finally {
        t.hook.fail = false;
      }
      expect((await t.call('GET', `/projects/${id}`, { token })).body).toMatchObject({ status: 'Active', rowVersion: 5 });
      expect(await t.outbox(accountId)).toEqual(before);
    });

    it('còn workflow hoạt động (bản giả) (EC19)', async () => {
      const { accountId, id, token } = await setup();
      t.activeWorkflows.set(id, 1);
      for (const action of ['archive', 'delete'] as const) {
        const response = await run(action, id, token);
        expect([response.status, response.body.code], action).toEqual([409, 'active_workflow_exists']);
      }
      expect((await t.call('GET', `/projects/${id}`, { token })).body).toMatchObject({ status: 'Active', rowVersion: 1 });
      expect(await changes(accountId)).toEqual(['created']);
      t.activeWorkflows.set(id, 0);
      expect((await run('archive', id, token)).status).toBe(200);
    });
  });

  describe('S04 — Research Context có phiên bản', () => {
    const setup = async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId, { context: { researchQuestion: 'Q1', keywords: ['a', 'b'], domain: 'CS' } });
      return { accountId, project, url: `/projects/${project.id}/context-versions`, token: await t.researcher(accountId) };
    };
    const versioned = async (accountId: string) =>
      (await t.events(accountId)).filter((event) => event.type === 'research_context.versioned');

    it('Research Context v2 sang v3 (PROJ-CONTEXT-001-AC01)', async () => {
      const { accountId, project, url, token } = await setup();
      const actor = { type: 'researcher', accountId };
      const create = (payload: unknown) => t.call('POST', url, { token, headers: idempotency(), body: payload });
      const v2 = await create({ researchQuestion: 'Q2', keywords: ['a', 'b'], domain: 'CS' });
      expect(v2.status).toBe(201);
      t.clock.now = new Date(t.clock.now.getTime() + 1000);
      const v3 = await create({
        researchQuestion: 'Q2', keywords: ['b', 'a'], scope: 'VN', basedOnVersionId: v2.body.id, sourceMessageId: randomUUID(),
      });
      expect(v3.status).toBe(201);
      expect(v3.body).toEqual({
        id: v3.body.id, accountId, projectId: project.id, versionNumber: 3, rowVersion: 1, researchQuestion: 'Q2', objectives: [],
        keywords: ['b', 'a'], constraints: [], scope: 'VN', confirmedBy: actor, createdBy: actor, createdAt: t.clock.now.toISOString(),
      });

      expect((await t.call('GET', `${url}/${v2.body.id}`, { token })).body).toEqual(v2.body);
      const history = await t.call('GET', url, { token });
      expect(history.status).toBe(200);
      expect(history.body.items.map((item: { versionNumber: number }) => item.versionNumber)).toEqual([3, 2, 1]);
      expect(history.body.items[0]).toEqual(v3.body);
      expect((await t.call('GET', `/projects/${project.id}`, { token })).body).toMatchObject({
        currentContextVersionId: v3.body.id, rowVersion: 3, lastActivityAt: t.clock.now.toISOString(),
      });

      const events = await versioned(accountId);
      expect(events.map((event) => event.data)).toEqual([
        { contextVersionId: project.currentContextVersionId, versionNumber: 1 },
        { contextVersionId: v2.body.id, versionNumber: 2, changedFields: ['researchQuestion'] },
        { contextVersionId: v3.body.id, versionNumber: 3, changedFields: ['domain', 'keywords', 'scope'] },
      ]);
      expect(events[2]).toMatchObject({
        projectId: project.id, actor, aggregate: { type: 'research_context_version', id: v3.body.id, version: 1 },
      });
      const audits = (await t.audits(accountId)).filter((event) => event.action === 'research_context_version.created');
      expect(audits).toHaveLength(2);
      expect(audits[1]).toMatchObject({
        projectId: project.id, actor, objectType: 'research_context_version', objectId: v3.body.id, objectVersion: 3,
      });
    });

    it('câu hỏi nghiên cứu trống', async () => {
      const { accountId, url, token } = await setup();
      for (const payload of [{}, { researchQuestion: '' }, { researchQuestion: 'Q', basedOnVersionId: 'x' }]) {
        const response = await t.call('POST', url, { token, headers: idempotency(), body: payload });
        expect([response.status, response.body.code], JSON.stringify(payload)).toEqual([400, 'validation_failed']);
      }
      expect(await versioned(accountId)).toHaveLength(1);
    });

    it('Research Context của project Archived (PID-00044-AC01, EC02)', async () => {
      const { accountId, project, url, token } = await setup();
      await t.forceArchive(project.id);
      const response = await t.call('POST', url, { token, headers: idempotency(), body: { researchQuestion: 'Q2' } });
      expect([response.status, response.body.code]).toEqual([409, 'project_archived']);
      expect(await versioned(accountId)).toHaveLength(1);
      expect((await t.call('GET', url, { token })).body.items).toHaveLength(1);
      expect((await t.call('GET', `${url}/${project.currentContextVersionId}`, { token })).status).toBe(200);
    });

    it('token agent tạo Research Context (EC11)', async () => {
      const { accountId, project, url } = await setup();
      for (const token of [await t.agent(accountId, project.id), await t.system('gateway', accountId)]) {
        const response = await t.call('POST', url, { token, headers: idempotency(), body: { researchQuestion: 'Q2' } });
        expect([response.status, response.body.code]).toEqual([403, 'caller_not_allowed']);
      }
      expect(await versioned(accountId)).toHaveLength(1);
    });

    it('project khác tài khoản, đã xóa, version của project khác (EC04, EC12)', async () => {
      const { accountId, project, url, token } = await setup();
      const other = await t.createProject(accountId);
      expect((await t.call('GET', `${url}/${other.currentContextVersionId}`, { token })).status).toBe(404);
      const attempt = async (as: string) => [
        (await t.call('GET', url, { token: as })).status,
        (await t.call('POST', url, { token: as, headers: idempotency(), body: { researchQuestion: 'Q2' } })).status,
      ];
      expect(await attempt(await t.researcher(randomUUID()))).toEqual([404, 404]);
      await t.call('DELETE', `/projects/${project.id}`, { token, headers: idempotency() });
      expect(await attempt(token)).toEqual([404, 404]);
    });

    it('basedOnVersionId lệch (EC20)', async () => {
      const { accountId, project, url, token } = await setup();
      const create = (payload: unknown) => t.call('POST', url, { token, headers: idempotency(), body: payload });
      expect((await create({ researchQuestion: 'Q2', basedOnVersionId: project.currentContextVersionId })).status).toBe(201);
      const stale = await create({ researchQuestion: 'Q3', basedOnVersionId: project.currentContextVersionId });
      expect([stale.status, stale.body.code]).toEqual([409, 'base_revision_mismatch']);
      expect(await versioned(accountId)).toHaveLength(2);
    });

    it('hai lệnh tạo đồng thời (EC20)', async () => {
      const { accountId, project, url, token } = await setup();
      const create = (payload: unknown) => t.call('POST', url, { token, headers: idempotency(), body: payload });
      const both = await Promise.all([create({ researchQuestion: 'A' }), create({ researchQuestion: 'B' })]);
      expect(both.map((response) => response.status)).toEqual([201, 201]);
      expect(both.map((response) => response.body.versionNumber).sort()).toEqual([2, 3]);
      const { currentContextVersionId } = (await t.call('GET', `/projects/${project.id}`, { token })).body;
      expect(both.find((response) => response.body.versionNumber === 3)?.body.id).toBe(currentContextVersionId);

      const based = await Promise.all(
        ['C', 'D'].map((researchQuestion) => create({ researchQuestion, basedOnVersionId: currentContextVersionId })),
      );
      expect(based.map((response) => response.status).sort()).toEqual([201, 409]);
      expect(await versioned(accountId)).toHaveLength(4);
    });

    it('Idempotency-Key lặp (EC07)', async () => {
      const { accountId, url, token } = await setup();
      const other = await t.createProject(accountId);
      const headers = idempotency();
      const create = (path: string, researchQuestion: string, as: Record<string, string> = headers) =>
        t.call('POST', path, { token, headers: as, body: { researchQuestion } });
      const first = await create(url, 'Q2');
      const second = await create(url, 'Q2');
      expect([second.status, second.body]).toEqual([201, first.body]);
      expect((await create(url, 'Q3')).status).toBe(422);
      expect((await create(`/projects/${other.id}/context-versions`, 'Q2')).status).toBe(422);
      expect((await create(url, 'Q2', {})).status).toBe(400);
      expect(await versioned(accountId)).toHaveLength(3);
    });
  });
});
