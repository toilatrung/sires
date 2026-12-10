// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Kiểm đầu vào theo docs/api-design (paths/07-workspace-and-project.yaml, components/schemas/project.yaml) bằng Zod; sai →
// 400 validation_failed có errors[].field. Trường lạ bị bỏ qua. Kiểu suy ra từ schema phải gán được cho type của hợp đồng.

import type { PublicApi } from '@sires/contracts';
import { isUuid, ProblemException, validationProblem } from '@sires/platform';
import { z } from 'zod';
import { RESEARCH_PROJECT_STATUSES } from '../domain/state-machines';

type Schemas = PublicApi.components['schemas'];

// PostgreSQL không lưu được U+0000 (text, jsonb) và surrogate lẻ (jsonb).
const isStorable = (value: string) => !value.includes('\0') && !/\p{Surrogate}/u.test(value);

/** Chuỗi có độ dài tính theo ký tự Unicode, như minLength/maxLength của JSON Schema và length() của DDL. */
const text = (limits: { min?: number; max?: number } = {}) =>
  z.string().superRefine((value, ctx) => {
    const { min = 0, max = Infinity } = limits;
    const length = [...value].length;
    const issue = { origin: 'string', inclusive: true, input: value } as const;
    if (length < min) ctx.addIssue({ ...issue, code: 'too_small', minimum: min, message: `Cần ít nhất ${min} ký tự` });
    if (length > max) ctx.addIssue({ ...issue, code: 'too_big', maximum: max, message: `Tối đa ${max} ký tự` });
    if (!isStorable(value)) ctx.addIssue({ code: 'custom', message: 'Có ký tự không hợp lệ' });
  });

const language = z.enum(['vi', 'en']);

const contextShape = {
  researchQuestion: text({ min: 1 }),
  objectives: z.array(text()).optional(),
  domain: text().optional(),
  keywords: z.array(text()).optional(),
  scope: text().optional(),
  constraints: z.array(text()).optional(),
  outputType: z.enum(['article', 'thesis', 'report', 'other']).optional(),
  manuscriptLanguage: language.optional(),
  citationStyle: text().optional(),
} satisfies Record<keyof Schemas['ResearchContextInput'], z.ZodType>;

const projectFields = {
  name: text({ min: 1, max: 200 }),
  shortDescription: text({ max: 1000 }).optional(),
  agentResponseLanguage: language.optional(),
};

export const projectCreateSchema = z.object({
  ...projectFields,
  context: z.object(contextShape),
}) satisfies z.ZodType<Schemas['ProjectCreate']>;

export const projectUpdateSchema = z
  .object({ ...projectFields, name: projectFields.name.optional() })
  .refine((patch) => Object.keys(patch).length > 0, { message: 'Cần ít nhất một trường để sửa' }) satisfies z.ZodType<
  Schemas['ProjectUpdate']
>;

export const contextVersionCreateSchema = z.object({
  ...contextShape,
  basedOnVersionId: z.string().refine(isUuid, { message: 'Không phải UUID' }).optional(),
}) satisfies z.ZodType<Schemas['ResearchContextInput']>;

export type ContextVersionCreate = z.infer<typeof contextVersionCreateSchema>;
export type ProjectCreate = z.infer<typeof projectCreateSchema>;
export type ProjectUpdate = z.infer<typeof projectUpdateSchema>;

export const PROJECT_SORTS = ['lastActivityAt', 'name', 'createdAt'] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];

const limitSchema = z.coerce.number().int().min(1).max(200).default(50);

const projectListSchema = z.object({
  /** `deleted`: project đã xóa mềm còn trong hạn khôi phục. */
  status: z.enum([...RESEARCH_PROJECT_STATUSES, 'deleted']).optional(),
  sort: z.enum(PROJECT_SORTS).default('lastActivityAt'),
  limit: limitSchema,
  cursor: z.string().optional(),
});

export const searchQuerySchema = z.object({
  q: text({ min: 1, max: 200 }),
  projectId: z.string().refine(isUuid, { message: 'Không phải UUID' }).optional(),
  limit: limitSchema,
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export interface ProjectListQuery extends Omit<z.infer<typeof projectListSchema>, 'cursor'> {
  readonly after?: ProjectCursor;
}

/** Vị trí của dòng cuối trang trước: giá trị cột sắp (thời điểm là micro giây từ epoch) và id. */
export interface ProjectCursor {
  readonly value: string;
  readonly id: string;
}

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw validationProblem(parsed.error, input);
  return parsed.data;
}

export function parseProjectListQuery(input: unknown): ProjectListQuery {
  const { cursor, ...query } = parseInput(projectListSchema, input);
  return cursor === undefined ? query : { ...query, after: decodeCursor(cursor, query.sort) };
}

/** Cursor mang theo `sort`: dùng lại với cách sắp khác là sai, không trả trang lệch. */
export function encodeCursor(sort: ProjectSort, { value, id }: ProjectCursor): string {
  return Buffer.from(JSON.stringify([sort, value, id]), 'utf8').toString('base64url');
}

const cursorSchema = z.tuple([z.enum(PROJECT_SORTS), text(), z.string().refine(isUuid)]);

function decodeCursor(cursor: string, sort: ProjectSort): ProjectCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    decoded = undefined;
  }
  const parsed = cursorSchema.safeParse(decoded);
  if (!parsed.success || parsed.data[0] !== sort || (sort !== 'name' && !/^\d{1,16}$/.test(parsed.data[1]))) {
    throw new ProblemException('validation_failed', {
      errors: [{ field: 'cursor', code: 'invalid_value', message: 'cursor không phải nextCursor của danh sách này' }],
    });
  }
  return { value: parsed.data[1], id: parsed.data[2] };
}

/** Id trong đường dẫn; không phải UUID thì không có đối tượng nào mang id đó → 404 như không tồn tại. */
export function pathId(value: string): string {
  if (!isUuid(value)) throw new ProblemException('not_found');
  return value;
}
