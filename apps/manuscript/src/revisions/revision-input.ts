// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { ProblemException, isUuid, type ActorRef, type ServiceAuthContext } from '@sires/platform';

export type Researcher = ActorRef & { type: 'researcher'; accountId: string };
export type Compiler = 'pdflatex' | 'xelatex';
type Operation = 'add' | 'modify' | 'delete' | 'rename';
export interface Change {
  path: string;
  operation: Operation;
  newPath?: string;
  content?: string;
  fileUploadId?: string;
  restoreFromRevisionId?: string;
  beforeHash?: string;
  afterHash?: string;
}

export const validation = (field: string): never => {
  throw new ProblemException('validation_failed', {
    errors: [{ field, code: 'invalid_value', message: 'Giá trị không hợp lệ' }],
  });
};

export function object(value: unknown, field = 'body'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return validation(field);
  return value as Record<string, unknown>;
}

export function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !isUuid(value)) return validation(field);
  return value.toLowerCase();
}

export function path(value: unknown, field: string): string {
  if (
    typeof value !== 'string' ||
    !value ||
    [...value].length > 300 ||
    [...value].some((character) => character.charCodeAt(0) < 32 || character === '\\' || character === ':') ||
    value.includes('..') ||
    value.split('/').some((segment) => segment === '' || segment === '.')
  )
    return validation(field);
  return value;
}

export function compiler(value: unknown): Compiler {
  if (value !== 'pdflatex' && value !== 'xelatex') return validation('compiler');
  return value;
}

export function fileType(pathname: string) {
  const extension = pathname.toLowerCase().split('.').at(-1);
  if (extension === 'tex' || extension === 'bib') return extension;
  if (['png', 'jpg', 'jpeg', 'pdf', 'eps'].some((type) => type === extension)) return 'figure';
  return 'other';
}

function editablePath(value: unknown, field: string): string {
  const result = path(value, field);
  return result === 'bibliography/references.bib' ? validation(field) : result;
}

function optionalText(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : validation(field);
}

function optionalUuid(value: unknown, field: string): string | undefined {
  return value === undefined ? undefined : uuid(value, field);
}

function hash(value: unknown, field: string): string | undefined {
  const text = optionalText(value, field);
  if (text !== undefined && !/^[a-f0-9]{64}$/.test(text)) return validation(field);
  return text;
}

function change(value: unknown, field: string, manual: boolean): Change {
  const row = object(value, field);
  const changePath = editablePath(row.path, `${field}.path`);
  const operation = manual ? 'add' : row.operation;
  if (operation !== 'add' && operation !== 'modify' && operation !== 'delete' && operation !== 'rename') {
    return validation(`${field}.operation`);
  }
  const content = optionalText(row.content, `${field}.content`);
  const fileUploadId = optionalUuid(row.fileUploadId, `${field}.fileUploadId`);
  const restoreFromRevisionId = manual
    ? undefined
    : optionalUuid(row.restoreFromRevisionId, `${field}.restoreFromRevisionId`);
  const sources = [content, fileUploadId, restoreFromRevisionId].filter((source) => source !== undefined).length;
  if (sources !== (operation === 'add' || operation === 'modify' ? 1 : 0)) return validation(`${field}.content`);
  const newPath = operation === 'rename' ? editablePath(row.newPath, `${field}.newPath`) : undefined;
  if (row.newPath !== undefined && newPath === undefined) return validation(`${field}.newPath`);
  return {
    path: changePath,
    operation,
    newPath,
    content,
    fileUploadId,
    restoreFromRevisionId,
    beforeHash: hash(row.beforeHash, `${field}.beforeHash`),
  };
}

function changes(value: unknown, field: string, manual: boolean): Change[] {
  if (!Array.isArray(value) || value.length === 0) return validation(field);
  const paths = new Set<string>();
  return value.map((item, index) => {
    const id = `${field}.${index}`;
    const result = change(item, id, manual);
    for (const [name, pathname] of [
      ['path', result.path],
      ['newPath', result.newPath],
    ] as const) {
      if (pathname === undefined) continue;
      if (paths.has(pathname)) return validation(`${id}.${name}`);
      paths.add(pathname);
    }
    return result;
  });
}

export function revisionInput(value: unknown) {
  const row = object(value);
  return {
    baseRevisionId: uuid(row.baseRevisionId, 'baseRevisionId'),
    changes: changes(row.changes, 'changes', false),
    message: optionalText(row.message, 'message'),
  };
}

export function manualInput(value: unknown, accountId: string) {
  const row = object(value);
  const actor = object(row.submittedBy, 'submittedBy');
  if (actor.type !== 'researcher' || uuid(actor.accountId, 'submittedBy.accountId') !== accountId) {
    return validation('submittedBy');
  }
  const artifactIds = row.artifactVersionIds ?? [];
  if (!Array.isArray(artifactIds)) return validation('artifactVersionIds');
  return {
    taskId: uuid(row.taskId, 'taskId'),
    submittedBy: { type: 'researcher', accountId } satisfies Researcher,
    artifactVersionIds: artifactIds.map((id, index) => uuid(id, `artifactVersionIds.${index}`)),
    changes: changes(row.files, 'files', true),
  };
}

export function requestScope(auth: ServiceAuthContext | undefined, id: string) {
  if (!auth?.accountId) throw new ProblemException('invalid_service_token');
  const projectId = uuid(id, 'projectId');
  if (auth.projectId && auth.projectId.toLowerCase() !== projectId) {
    throw new ProblemException('not_found');
  }
  return { accountId: auth.accountId.toLowerCase(), projectId };
}
