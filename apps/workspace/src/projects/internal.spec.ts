// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Ba operation nội bộ của docs/api-design/internal/workspace.yaml (PID-00044 S05) trên ứng dụng thật, PostgreSQL thật (cần
// Docker), vai trò thật của service. Mỗi test dùng tài khoản riêng.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ProjectsApp, startProjectsApp } from './projects.testkit';

describe('API nội bộ của workspace (PID-00044 S05)', () => {
  let t: ProjectsApp;

  beforeAll(async () => {
    t = await startProjectsApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  const bundle = (projectId: string, token: string) => t.call('GET', `/internal/projects/${projectId}/context-bundle`, { token });
  const directory = (accountId: string, token: string) => t.call('GET', `/internal/accounts/${accountId}/project-directory`, { token });
  const search = (token: string, query: Record<string, string>) =>
    t.call('GET', `/internal/search?${new URLSearchParams(query).toString()}`, { token });
  const remove = async (accountId: string, projectId: string) => {
    const headers = { 'idempotency-key': randomUUID() };
    const response = await t.call('DELETE', `/projects/${projectId}`, { token: await t.researcher(accountId), headers });
    expect(response.status).toBe(200);
  };
  const denials = async (accountId: string) => (await t.audits(accountId)).filter((event) => event.action.endsWith('.access_denied'));

  describe('getProjectContextBundle', () => {
    it('bundle chỉ của project trong token (CTX-ISOLATION-001-AC02, EC13)', async () => {
      const accountId = randomUUID();
      const p1 = await t.createProject(accountId, { name: 'P1', context: { researchQuestion: 'Chỉ P1' } });
      const p2 = await t.createProject(accountId, { name: 'P2', context: { researchQuestion: 'Chỉ P2' } });
      const token = await t.agent(accountId, p1.id);

      const own = await bundle(p1.id, token);
      expect(own.status).toBe(200);
      expect(own.body.project).toEqual(p1);
      expect(own.body.researchContext).toMatchObject({ id: p1.currentContextVersionId, projectId: p1.id, researchQuestion: 'Chỉ P1' });
      expect(JSON.stringify(own.body)).not.toContain('P2');
      expect(await denials(accountId)).toEqual([]);

      const other = await bundle(p2.id, token);
      expect([other.status, other.body.code]).toEqual([404, 'not_found']);
      const events = await denials(accountId);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        action: 'research_project.access_denied', objectType: 'research_project', objectId: p2.id, projectId: p1.id,
        actor: { type: 'agent', agent: 'orchestrator' },
      });

      const refused = [
        await t.agent(accountId, p1.id, ['evidence']),
        await t.agent(accountId),
        await t.system('agent-core', accountId, p1.id),
        await t.system('planning', accountId, p2.id),
      ];
      for (const [index, as] of refused.entries()) {
        expect((await bundle(p1.id, as)).status, String(index)).toBe(404);
        expect(await denials(accountId), String(index)).toHaveLength(index + 2);
      }
    });

    it('planning đọc được; project Archived đọc được (EC13)', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId);
      await t.forceArchive(project.id);
      for (const token of [await t.system('planning', accountId), await t.system('planning', accountId, project.id)]) {
        const response = await bundle(project.id, token);
        expect(response.status).toBe(200);
        expect(response.body.project).toMatchObject({ id: project.id, status: 'Archived' });
      }
    });

    it('service ngoài x-callers', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId);
      for (const token of [await t.system('library', accountId), await t.researcher(accountId)]) {
        const response = await bundle(project.id, token);
        expect([response.status, response.body.code]).toEqual([403, 'caller_not_allowed']);
      }
      expect((await t.call('GET', `/internal/projects/${project.id}/context-bundle`)).status).toBe(401);
    });

    it('bundle project tài khoản khác (CTX-ISOLATION-001-AC01, EC12)', async () => {
      const owner = randomUUID();
      const project = await t.createProject(owner);
      const accountId = randomUUID();
      const own = await t.createProject(accountId);
      for (const [index, token] of [await t.agent(accountId, own.id), await t.agent(accountId, project.id)].entries()) {
        const response = await bundle(project.id, token);
        expect([response.status, response.body.code]).toEqual([404, 'not_found']);
        expect(await denials(accountId)).toHaveLength(index + 1);
      }
      expect(await denials(owner)).toEqual([]);
    });

    it('entry có tham chiếu có phiên bản (CTX-ASSEMBLY-001-AC01)', async () => {
      const accountId = randomUUID();
      const project = await t.createProject(accountId, { name: 'Tên', shortDescription: 'Mô tả' });
      const researcher = await t.researcher(accountId);
      let contextId = '';
      for (const researchQuestion of ['Q2', 'Q3']) {
        const created = await t.call('POST', `/projects/${project.id}/context-versions`, {
          token: researcher, headers: { 'idempotency-key': randomUUID() }, body: { researchQuestion, keywords: ['k'] },
        });
        contextId = created.body.id;
      }
      const { body } = await bundle(project.id, await t.agent(accountId, project.id));
      expect(body.bundle.entries).toEqual([
        {
          ref: { type: 'research_context_version', id: contextId, version: 3 },
          layer: 6,
          content: { researchQuestion: 'Q3', objectives: [], keywords: ['k'], constraints: [] },
        },
        {
          ref: { type: 'research_project', id: project.id, version: 3 },
          layer: 6,
          title: 'Tên',
          content: { name: 'Tên', shortDescription: 'Mô tả', status: 'Active' },
        },
      ]);
    });

    it('missingEssentials (EC23)', async () => {
      const accountId = randomUUID();
      const missing = async (context: Record<string, unknown>) => {
        const project = await t.createProject(accountId, { context: { researchQuestion: 'Q', ...context } });
        return (await bundle(project.id, await t.agent(accountId, project.id))).body.missingEssentials;
      };
      const complete = { objectives: ['o'], scope: 's', constraints: ['c'], outputType: 'article' };
      expect(await missing({})).toEqual(['objectives', 'scope', 'constraints', 'outputType']);
      expect(await missing({ ...complete, objectives: [], scope: ' ' })).toEqual(['objectives', 'scope']);
      expect(await missing(complete)).toEqual([]);
    });
  });

  describe('getProjectDirectory', () => {
    it('directory không có nội dung (WS-CHAT-001-AC01, EC14)', async () => {
      const accountId = randomUUID();
      const a = await t.createProject(accountId, { name: 'A', shortDescription: 'bí mật' });
      const b = await t.createProject(accountId, { name: 'B' });
      await t.forceArchive(b.id);
      await t.createProject(randomUUID(), { name: 'Của tài khoản khác' });
      const response = await directory(accountId, await t.agent(accountId));
      expect(response.status).toBe(200);
      expect(Object.keys(response.body)).toEqual(['items']);
      const items = [...response.body.items].sort((x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name));
      expect(items).toEqual([
        { projectId: a.id, name: 'A', status: 'Active', lastActivityAt: a.lastActivityAt },
        { projectId: b.id, name: 'B', status: 'Archived', lastActivityAt: b.lastActivityAt },
      ]);
      expect((await directory(accountId, await t.system('planning', accountId))).status).toBe(403);
    });

    it('directory accountId khác token (EC14)', async () => {
      const owner = randomUUID();
      await t.createProject(owner);
      const accountId = randomUUID();
      await t.createProject(accountId);
      const response = await directory(owner, await t.agent(accountId));
      expect([response.status, response.body]).toEqual([200, { items: [] }]);
      const events = await denials(accountId);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ action: 'project_directory.access_denied', objectType: 'account', objectId: owner });
      expect(await denials(owner)).toEqual([]);
    });
  });

  describe('searchWorkspace', () => {
    const ids = (response: { body: { items: { objectId: string }[] } }) => response.body.items.map((item) => item.objectId).sort();

    it('tìm theo tài khoản (WS-SEARCH-001-AC01)', async () => {
      const accountId = randomUUID();
      const mine = await t.createProject(accountId, { name: 'Survey of methods' });
      await t.createProject(accountId, { name: 'Khác' });
      await t.createProject(randomUUID(), { name: 'Survey của người khác' });
      const response = await search(await t.researcher(accountId), { q: 'survey' });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        items: [{ objectType: 'project', objectId: mine.id, projectId: mine.id, title: 'Survey of methods', score: expect.any(Number) }],
      });
      expect(response.body.items[0].score).toBeGreaterThan(0);
    });

    it('tìm trong project (WS-SEARCH-001-AC02)', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      const p = await t.createProject(accountId, { name: 'Survey P' });
      const q = await t.createProject(accountId, { name: 'Q', shortDescription: 'a survey' });
      await t.forceArchive(q.id);
      expect(ids(await search(token, { q: 'survey', projectId: p.id }))).toEqual([p.id]);
      const all = await search(token, { q: 'survey' });
      expect(ids(all)).toEqual([p.id, q.id].sort());
      // Khớp ở tên xếp trước khớp ở mô tả.
      expect(all.body.items[0].objectId).toBe(p.id);
      expect((await search(token, { q: 'survey', limit: '1' })).body.items).toHaveLength(1);
    });

    it('tìm không dấu (EC15)', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      const project = await t.createProject(accountId, { name: 'Học máy ứng dụng' });
      for (const q of ['hoc may', 'HỌC MÁY', 'ung dung']) expect(ids(await search(token, { q })), q).toEqual([project.id]);
    });

    it('tham số sai và service ngoài x-callers (EC15)', async () => {
      const accountId = randomUUID();
      const token = await t.researcher(accountId);
      const cases: [Record<string, string>, string][] = [
        [{}, 'q'], [{ q: '' }, 'q'], [{ q: 'x'.repeat(201) }, 'q'], [{ q: 'a', limit: '0' }, 'limit'], [{ q: 'a', limit: '201' }, 'limit'],
        [{ q: 'a', projectId: 'x' }, 'projectId'],
      ];
      for (const [query, field] of cases) {
        const response = await search(token, query);
        expect(response.status, JSON.stringify(query)).toBe(400);
        expect(response.body.errors[0].field, JSON.stringify(query)).toBe(field);
      }
      for (const as of [await t.agent(accountId), await t.system('planning', accountId)]) {
        expect((await search(as, { q: 'a' })).status).toBe(403);
      }
    });
  });

  it('project đã xóa không hiện (PROJ-CRUD-003-AC05, EC04)', async () => {
    const accountId = randomUUID();
    const project = await t.createProject(accountId, { name: 'Survey đã xóa' });
    await remove(accountId, project.id);
    expect((await bundle(project.id, await t.agent(accountId, project.id))).status).toBe(404);
    expect((await directory(accountId, await t.agent(accountId))).body).toEqual({ items: [] });
    expect((await search(await t.researcher(accountId), { q: 'survey' })).body).toEqual({ items: [] });
    // Project của chính tài khoản, đã xóa: không phải truy cập trái phép.
    expect(await denials(accountId)).toEqual([]);
  });
});
