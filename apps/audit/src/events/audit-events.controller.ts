// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { type ArgumentMetadata, Controller, Delete, Get, Inject, Param, Patch, type PipeTransform, Post, Put, Query, type Type, UseGuards } from '@nestjs/common';
import { InternalCallers, ProblemException, ServiceAuth, type ServiceAuthContext, ServiceAuthGuard, ZodProblemValidationPipe } from '@sires/platform';
import { type AuditEventQuery, AuditEventQueryDto, ProjectParamsDto } from './audit-events.query';
import { type AuditEventPage, AuditEventsService } from './audit-events.service';

const PROJECT_PATH = 'projects/:projectId/audit-events';
const ACCOUNT_PATH = 'me/audit-events';
const PATHS = [PROJECT_PATH, ACCOUNT_PATH];

/**
 * Pipe của platform với DTO nêu rõ, không dựa vào design:paramtypes (vitest không sinh). Tham số của handler khai bằng
 * type, không bằng lớp DTO: nếu không, pipe toàn cục kiểm lần nữa trên giá trị đã đổi (cursor đã giải).
 */
const validated = (dto: Type<unknown>): PipeTransform => {
  const pipe = new ZodProblemValidationPipe();
  return { transform: (value: unknown, metadata: ArgumentMetadata) => pipe.transform(value, { ...metadata, metatype: dto }) };
};

/** listProjectAuditEvents, listAccountAuditEvents (path 14). Chỉ gateway gọi; tài khoản lấy từ token nội bộ. */
@Controller()
@UseGuards(ServiceAuthGuard)
@InternalCallers('gateway')
export class AuditEventsController {
  constructor(@Inject(AuditEventsService) private readonly events: AuditEventsService) {}

  @Get(PROJECT_PATH)
  listProjectAuditEvents(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param(validated(ProjectParamsDto)) params: { projectId: string },
    @Query(validated(AuditEventQueryDto)) query: AuditEventQuery,
  ): Promise<AuditEventPage> {
    return this.events.list(accountOf(auth), params.projectId, query);
  }

  @Get(ACCOUNT_PATH)
  listAccountAuditEvents(
    @ServiceAuth() auth: ServiceAuthContext,
    @Query(validated(AuditEventQueryDto)) query: AuditEventQuery,
  ): Promise<AuditEventPage> {
    return this.events.list(accountOf(auth), null, query);
  }

  // Audit Event chỉ ghi thêm (CTX-AUDIT-001-AC04): mọi method ghi trên hai đường dẫn trả 405.
  @Put(PATHS)
  put(): never { return refuse(); }

  @Patch(PATHS)
  patch(): never { return refuse(); }

  @Post(PATHS)
  post(): never { return refuse(); }

  @Delete(PATHS)
  delete(): never { return refuse(); }
}

function refuse(): never {
  throw new ProblemException('method_not_allowed');
}

function accountOf(auth: ServiceAuthContext): string {
  if (!auth.accountId) throw new ProblemException('invalid_service_token');
  return auth.accountId;
}
