// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable } from '@nestjs/common';
import type { PublicApi } from '@sires/contracts';
import {
  assertIfMatch,
  emitAudit,
  eventEnvelopeSchema,
  parseIdempotencyKey,
  ProblemException,
  runIdempotent,
  uuidv7,
  withAccountTransaction,
  writeEvent,
  type ServiceAuthContext,
  type TenantDatabase,
  type TenantTransaction,
} from '@sires/platform';
import { and, asc, desc, eq, lt } from 'drizzle-orm';
import { APP_DB } from '../db/database.module';
import {
  bibliographyEntries,
  manuscriptFiles,
  manuscriptRevisions,
  manuscripts,
  projectState,
  referenceState,
} from '../db/schema';
import { BlobStore, blobRef, type BlobInfo } from './blob-store';
import { fileType, path, validation, type Change, type Compiler, type Researcher } from './revision-input';
import { ResearchUploads } from './research-uploads';
import { templateFiles } from './templates';

const MANUSCRIPT_READ_SCOPE = 'manuscript_file';

interface Scope {
  accountId: string;
  projectId: string;
}
type Manuscript = typeof manuscripts.$inferSelect;
type Revision = typeof manuscriptRevisions.$inferSelect;
type RevisionDetails =
  | { source: 'direct_edit'; baseRevisionId: string; message?: string }
  | { source: 'manual_submission'; taskId: string; artifactVersionIds: string[] };

function revisionResponse(revision: Revision): PublicApi.components['schemas']['ManuscriptRevision'] {
  return {
    id: revision.id,
    revisionNumber: revision.revisionNumber,
    parentRevisionId: revision.parentRevisionId ?? undefined,
    changes: revision.changes,
    source: revision.source,
    changeProposalId: revision.changeProposalId ?? undefined,
    taskId: revision.taskId ?? undefined,
    artifactVersionIds: revision.artifactVersionIds,
    message: revision.message ?? undefined,
    createdBy: revision.createdBy,
    createdAt: revision.createdAt.toISOString(),
  };
}

function manuscriptResponse(row: Manuscript, revisionNumber: number): PublicApi.components['schemas']['Manuscript'] {
  return {
    id: row.id,
    accountId: row.accountId,
    projectId: row.projectId,
    initMode: row.initMode,
    mainFile: row.mainFile,
    compiler: row.compiler,
    bibliographyTool: { engine: row.bibliographyTool, package: 'natbib', style: row.bibliographyStyle },
    currentRevisionId: row.currentRevisionId,
    currentRevisionNumber: revisionNumber,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    updatedAt: row.updatedAt?.toISOString(),
    updatedBy: row.updatedBy ?? undefined,
    rowVersion: row.rowVersion,
  };
}

function fileColumns(blob: BlobInfo) {
  return { contentRef: blob.contentRef, contentHash: Buffer.from(blob.sha256, 'hex'), sizeBytes: blob.sizeBytes };
}

function decodeText(bytes: Buffer): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

async function findProjectState(tx: TenantTransaction, scope: Scope) {
  const [project] = await tx
    .select()
    .from(projectState)
    .where(and(eq(projectState.projectId, scope.projectId), eq(projectState.accountId, scope.accountId)));
  return project;
}

async function checkProject(tx: TenantTransaction, scope: Scope, write = false) {
  const project = await findProjectState(tx, scope);
  if (!project || project.deletedAt) throw new ProblemException('not_found');
  if (write && project.status === 'Archived') throw new ProblemException('project_archived');
}

async function getManuscript(tx: TenantTransaction, scope: Scope, lock = false, manual = false) {
  const query = tx
    .select()
    .from(manuscripts)
    .where(and(eq(manuscripts.projectId, scope.projectId), eq(manuscripts.accountId, scope.accountId)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw new ProblemException(manual ? 'action_not_allowed_in_state' : 'not_found');
  return row;
}

async function getRevision(tx: TenantTransaction, row: Manuscript, id = row.currentRevisionId) {
  const [revision] = await tx
    .select()
    .from(manuscriptRevisions)
    .where(and(eq(manuscriptRevisions.manuscriptId, row.id), eq(manuscriptRevisions.id, id)));
  if (!revision) throw new ProblemException('not_found');
  return revision;
}

async function revisionEvent(
  tx: TenantTransaction,
  row: Manuscript,
  revision: Revision,
  actor: Researcher,
  deleted = false,
) {
  const scope = { producer: 'manuscript', accountId: row.accountId, projectId: row.projectId, actor } as const;
  await emitAudit(tx, {
    ...scope,
    action: revision.source === 'init' ? 'manuscript.initialized' : 'manuscript.revision_created',
    objectType: 'manuscript',
    objectId: row.id,
    ...(deleted ? { apr: 'APR-08' } : {}),
  });
  await writeEvent(tx, {
    ...scope,
    type: 'manuscript.object_status_changed',
    aggregate: { type: 'manuscript_revision', id: revision.id, version: 1 },
    data: { objectType: 'revision', objectId: revision.id, toState: 'Created' },
  });
}

@Injectable()
export class RevisionsService {
  constructor(
    @Inject(APP_DB) private readonly database: TenantDatabase,
    @Inject(BlobStore) private readonly blobs: BlobStore,
    @Inject(ResearchUploads) private readonly uploads: ResearchUploads,
  ) {}

  async initialize(
    scope: Scope,
    actor: Researcher,
    key: string | undefined,
    mode: 'Default' | 'Blank',
    compiler: Compiler,
  ) {
    const result = await runIdempotent(
      this.database,
      {
        accountId: scope.accountId,
        key: parseIdempotencyKey(key),
        operation: 'initManuscript',
        body: { projectId: scope.projectId, initMode: mode, compiler },
      },
      async (tx) => {
        await checkProject(tx, scope, true);
        const revisionId = uuidv7();
        const [row] = await tx
          .insert(manuscripts)
          .values({
            ...scope,
            initMode: mode,
            compiler,
            createdBy: actor,
            currentRevisionId: revisionId,
          })
          .onConflictDoNothing({ target: manuscripts.projectId })
          .returning();
        if (!row) throw new ProblemException('action_not_allowed_in_state');

        const template = Object.entries(templateFiles(mode));
        const tree: Record<string, string> = Object.create(null);
        const changes: Change[] = [];
        for (const [name, content] of template) {
          const blob = await this.blobs.put(scope.accountId, Buffer.from(content));
          tree[name] = blob.sha256;
          changes.push({ path: name, operation: 'add', afterHash: blob.sha256 });
          await this.addFile(tx, row, name, blob, actor, row.createdAt);
        }
        const [revision] = await tx
          .insert(manuscriptRevisions)
          .values({
            ...scope,
            manuscriptId: row.id,
            id: revisionId,
            revisionNumber: 1,
            changes,
            tree: { ...tree },
            source: 'init',
            createdBy: actor,
            createdAt: row.createdAt,
          })
          .returning();
        await revisionEvent(tx, row, revision, actor);
        return { status: 201, body: manuscriptResponse(row, 1) };
      },
    );
    return result.body as ReturnType<typeof manuscriptResponse>;
  }

  read(scope: Scope) {
    return this.readTransaction(scope, async (tx, row) =>
      manuscriptResponse(row, (await getRevision(tx, row)).revisionNumber),
    );
  }

  update(
    scope: Scope,
    actor: Researcher,
    ifMatch: string | undefined,
    patch: { mainFile?: string; compiler?: Compiler },
  ) {
    return withAccountTransaction(this.database, scope.accountId, async (tx) => {
      await checkProject(tx, scope, true);
      const row = await getManuscript(tx, scope, true);
      assertIfMatch(ifMatch, row.rowVersion);
      if (patch.mainFile !== undefined) {
        const [file] = await tx
          .select({ id: manuscriptFiles.id })
          .from(manuscriptFiles)
          .where(
            and(
              eq(manuscriptFiles.manuscriptId, row.id),
              eq(manuscriptFiles.path, patch.mainFile),
              eq(manuscriptFiles.fileType, 'tex'),
              eq(manuscriptFiles.status, 'Active'),
            ),
          );
        if (!file) return validation('mainFile');
      }
      const [updated] = await tx
        .update(manuscripts)
        .set({ ...patch, updatedBy: actor, updatedAt: new Date() })
        .where(eq(manuscripts.id, row.id))
        .returning();
      await emitAudit(tx, {
        ...scope,
        producer: 'manuscript',
        actor,
        action: 'manuscript.build_config_updated',
        objectType: 'manuscript',
        objectId: row.id,
        objectVersion: updated.rowVersion,
      });
      return manuscriptResponse(updated, (await getRevision(tx, updated)).revisionNumber);
    });
  }

  async commit(scope: Scope, actor: Researcher, key: string | undefined, changes: Change[], details: RevisionDetails) {
    const manual = details.source === 'manual_submission';
    const idempotencyKey = parseIdempotencyKey(key);
    // H9 limits each file, not the request: any file over the limit refuses the whole request before a blob or row is
    // written, however many files it carries (EC28).
    for (const change of changes) {
      if (change.content !== undefined) this.blobs.assertSize(Buffer.byteLength(change.content));
    }
    const result = await runIdempotent(
      this.database,
      {
        accountId: scope.accountId,
        key: idempotencyKey,
        operation: manual ? 'createRevisionFromManualSubmission' : 'commitManuscriptChanges',
        body: { projectId: scope.projectId, actor, details, changes },
      },
      async (tx) => {
        await checkProject(tx, scope, true);
        const row = await getManuscript(tx, scope, true, manual);
        if (!manual && details.baseRevisionId !== row.currentRevisionId)
          throw new ProblemException('base_revision_mismatch');
        const previous = await getRevision(tx, row);
        const active = await tx
          .select()
          .from(manuscriptFiles)
          .where(and(eq(manuscriptFiles.manuscriptId, row.id), eq(manuscriptFiles.status, 'Active')));
        const byPath = new Map(active.map((file) => [file.path, file]));
        const tree: Record<string, string> = Object.assign(Object.create(null), previous.tree);
        const recorded: Change[] = [];
        const now = new Date(Math.max(Date.now(), previous.createdAt.getTime() + 1));

        for (const [index, change] of changes.entries()) {
          const existing = byPath.get(change.path);
          const beforeHash = existing?.contentHash.toString('hex');
          const field = `${manual ? 'files' : 'changes'}.${index}`;
          if (manual && beforeHash !== change.beforeHash) throw new ProblemException('base_revision_mismatch');
          const operation = manual ? (existing ? 'modify' : 'add') : change.operation;
          if ((operation === 'add') === Boolean(existing)) return validation(`${field}.path`);
          const entry: Change = { path: change.path, operation, beforeHash };
          if (operation === 'rename' && change.newPath && byPath.has(change.newPath))
            return validation(`${field}.newPath`);

          if (operation === 'delete' || operation === 'rename') {
            if (!existing) return validation(`${field}.path`);
            await tx
              .update(manuscriptFiles)
              .set({ status: 'Deleted', deletedAt: now, updatedAt: now, updatedBy: actor })
              .where(eq(manuscriptFiles.id, existing.id));
            delete tree[change.path];
            if (operation === 'rename' && change.newPath && beforeHash) {
              const blob = { contentRef: existing.contentRef, sizeBytes: existing.sizeBytes, sha256: beforeHash };
              await this.addFile(tx, row, change.newPath, blob, actor, now);
              entry.newPath = change.newPath;
              entry.afterHash = beforeHash;
              tree[change.newPath] = beforeHash;
            }
          } else {
            const blob = await this.resolveBlob(tx, row, change, field);
            if (!existing) await this.addFile(tx, row, change.path, blob, actor, now);
            else
              await tx
                .update(manuscriptFiles)
                .set({ ...fileColumns(blob), updatedBy: actor, updatedAt: now })
                .where(eq(manuscriptFiles.id, existing.id));
            entry.afterHash = blob.sha256;
            tree[change.path] = blob.sha256;
          }
          recorded.push(entry);
        }

        const [revision] = await tx
          .insert(manuscriptRevisions)
          .values({
            ...scope,
            manuscriptId: row.id,
            revisionNumber: previous.revisionNumber + 1,
            parentRevisionId: previous.id,
            source: details.source,
            changes: recorded,
            tree: { ...tree },
            createdBy: actor,
            createdAt: now,
            ...(manual
              ? { taskId: details.taskId, artifactVersionIds: details.artifactVersionIds }
              : { message: details.message }),
          })
          .returning();
        await tx
          .update(manuscripts)
          .set({ currentRevisionId: revision.id, updatedBy: actor, updatedAt: now })
          .where(eq(manuscripts.id, row.id));
        await revisionEvent(
          tx,
          row,
          revision,
          actor,
          recorded.some((change) => change.operation === 'delete'),
        );
        return { status: 201, body: revisionResponse(revision) };
      },
    );
    return result.body as ReturnType<typeof revisionResponse>;
  }

  revision(scope: Scope, revisionId: string) {
    return this.readTransaction(scope, async (tx, row) => revisionResponse(await getRevision(tx, row, revisionId)));
  }

  revisions(scope: Scope, limit: number, cursor: number | undefined) {
    return this.readTransaction(scope, async (tx, row) => {
      const items = await tx
        .select()
        .from(manuscriptRevisions)
        .where(
          and(
            eq(manuscriptRevisions.manuscriptId, row.id),
            cursor !== undefined ? lt(manuscriptRevisions.revisionNumber, cursor) : undefined,
          ),
        )
        .orderBy(desc(manuscriptRevisions.revisionNumber))
        .limit(limit + 1);
      return {
        items: items.slice(0, limit).map(revisionResponse),
        nextCursor:
          items.length > limit ? Buffer.from(String(items[limit - 1].revisionNumber)).toString('base64url') : undefined,
      };
    });
  }

  files(scope: Scope, revisionId?: string) {
    return this.readTransaction(scope, async (tx, row) => {
      const revision = await getRevision(tx, row, revisionId);
      const { files, versions } = await this.fileSnapshot(tx, row, revision);
      const items = await Promise.all(
        files.map(async (file) => {
          const hash = revision.tree[file.path];
          const sizeBytes =
            file.contentHash.toString('hex') === hash
              ? file.sizeBytes
              : (await this.blobs.get(scope.accountId, hash)).length;
          return {
            id: file.id,
            path: file.path,
            fileType: file.fileType,
            status: 'Active',
            contentHash: hash,
            sizeBytes,
            updatedInRevision: versions.get(file.path),
          };
        }),
      );
      return { revisionId: revision.id, items };
    });
  }

  content(scope: Scope, fileId: string, revisionId?: string) {
    return this.readTransaction(scope, async (tx, row) => {
      const revision = await getRevision(tx, row, revisionId);
      const { files } = await this.fileSnapshot(tx, row, revision);
      const file = files.find((candidate) => candidate.id === fileId);
      if (!file) throw new ProblemException('not_found');
      const hash = revision.tree[file.path];
      const bytes = await this.blobs.get(scope.accountId, hash);
      const mediaType =
        file.fileType !== 'figure' && decodeText(bytes) !== undefined
          ? 'text/plain; charset=utf-8'
          : 'application/octet-stream';
      return { bytes, hash, mediaType };
    });
  }

  async contextBundle(auth: ServiceAuthContext | undefined, projectId: string, paths: string[]) {
    if (!auth?.accountId) throw new ProblemException('invalid_service_token');
    const actor = eventEnvelopeSchema.shape.actor.safeParse(auth.actor).data;
    if (!actor) throw new ProblemException('invalid_service_token');

    const scope = { accountId: auth.accountId.toLowerCase(), projectId };
    const mayRead =
      actor.type === 'agent' &&
      auth.projectId?.toLowerCase() === projectId &&
      auth.agentScope?.read?.includes(MANUSCRIPT_READ_SCOPE);

    const result = await withAccountTransaction(this.database, scope.accountId, async (tx) => {
      const project = mayRead ? await findProjectState(tx, scope) : undefined;
      if (!project) {
        // Commit the denial in the caller's account. The requested project may belong to another account.
        await emitAudit(tx, {
          producer: 'manuscript',
          accountId: scope.accountId,
          actor,
          action: 'manuscript.access_denied',
          objectType: 'research_project',
          objectId: projectId,
          summary: 'Từ chối đọc bản thảo ngoài phạm vi của token',
        });
        return undefined;
      }
      if (project.deletedAt) throw new ProblemException('not_found');
      const row = await getManuscript(tx, scope);
      const revision = await getRevision(tx, row);
      const { files } = await this.fileSnapshot(tx, row, revision);
      const byPath = new Map(files.map((file) => [file.path, file]));
      const entries = [];
      for (const name of paths.length ? new Set(paths) : [row.mainFile]) {
        const file = byPath.get(name);
        if (!file) continue;
        const contentHash = revision.tree[name];
        const bytes = await this.blobs.get(scope.accountId, contentHash);
        const text = file.fileType === 'figure' ? undefined : decodeText(bytes);
        const content =
          text !== undefined ? { path: name, contentHash, text } : { path: name, contentHash, sizeBytes: bytes.length };
        entries.push({
          ref: { type: 'manuscript_file', id: file.id, version: revision.revisionNumber },
          layer: 4,
          title: name,
          content,
        });
      }
      const citationKeys = await tx
        .select({ key: bibliographyEntries.bibtexKey, referenceId: bibliographyEntries.referenceId })
        .from(bibliographyEntries)
        .innerJoin(
          referenceState,
          and(
            eq(referenceState.referenceId, bibliographyEntries.referenceId),
            eq(referenceState.accountId, bibliographyEntries.accountId),
            eq(referenceState.approvalStatus, 'Trusted'),
          ),
        )
        .where(eq(bibliographyEntries.manuscriptId, row.id))
        .orderBy(asc(bibliographyEntries.bibtexKey));
      return { revisionId: revision.id, fileTree: files.map((file) => file.path), bundle: { entries }, citationKeys };
    });
    if (!result) throw new ProblemException('not_found');
    return result;
  }

  private readTransaction<T>(scope: Scope, work: (tx: TenantTransaction, row: Manuscript) => Promise<T>) {
    return withAccountTransaction(this.database, scope.accountId, async (tx) => {
      await checkProject(tx, scope);
      return work(tx, await getManuscript(tx, scope));
    });
  }

  private addFile(tx: TenantTransaction, row: Manuscript, name: string, blob: BlobInfo, actor: Researcher, at: Date) {
    return tx.insert(manuscriptFiles).values({
      accountId: row.accountId,
      projectId: row.projectId,
      manuscriptId: row.id,
      path: name,
      fileType: fileType(path(name, 'path')),
      ...fileColumns(blob),
      createdBy: actor,
      createdAt: at,
    });
  }

  private async resolveBlob(tx: TenantTransaction, row: Manuscript, change: Change, field: string): Promise<BlobInfo> {
    if (change.content !== undefined) return this.blobs.put(row.accountId, Buffer.from(change.content));
    if (change.fileUploadId) {
      return this.blobs.put(row.accountId, await this.uploads.get(change.fileUploadId, row));
    }
    const [source] = await tx
      .select({ tree: manuscriptRevisions.tree })
      .from(manuscriptRevisions)
      .where(
        and(
          eq(manuscriptRevisions.manuscriptId, row.id),
          eq(manuscriptRevisions.id, change.restoreFromRevisionId ?? ''),
        ),
      );
    const hash = source && Object.hasOwn(source.tree, change.path) ? source.tree[change.path] : undefined;
    if (!hash) return validation(`${field}.restoreFromRevisionId`);
    const sizeBytes = (await this.blobs.get(row.accountId, hash)).length;
    return { sha256: hash, contentRef: blobRef(row.accountId, hash), sizeBytes };
  }

  private async fileSnapshot(tx: TenantTransaction, row: Manuscript, revision: Revision) {
    const rows = await tx
      .select()
      .from(manuscriptFiles)
      .where(eq(manuscriptFiles.manuscriptId, row.id))
      .orderBy(asc(manuscriptFiles.path), desc(manuscriptFiles.createdAt));
    const files = rows.filter(
      (file) =>
        Object.hasOwn(revision.tree, file.path) &&
        file.createdAt <= revision.createdAt &&
        (!file.deletedAt || revision.createdAt < file.deletedAt),
    );
    const history = await tx
      .select({ revisionNumber: manuscriptRevisions.revisionNumber, changes: manuscriptRevisions.changes })
      .from(manuscriptRevisions)
      .where(
        and(
          eq(manuscriptRevisions.manuscriptId, row.id),
          lt(manuscriptRevisions.revisionNumber, revision.revisionNumber + 1),
        ),
      )
      .orderBy(desc(manuscriptRevisions.revisionNumber));
    const versions = new Map<string, number>();
    for (const event of history) {
      for (const change of event.changes) {
        const name = change.newPath ?? change.path;
        if (!versions.has(name)) versions.set(name, event.revisionNumber);
      }
    }
    return { files, versions };
  }
}
