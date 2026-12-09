// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  formatEtag,
  InternalCallers,
  ProblemException,
  ServiceAuth,
  ServiceAuthGuard,
  type ServiceAuthContext,
} from '@sires/platform';
import {
  compiler,
  manualInput,
  object,
  path,
  requestScope,
  revisionInput,
  uuid,
  validation,
  type Researcher,
} from './revision-input';
import { RevisionsService } from './revisions.service';

type Reply = { header(name: string, value: string): void };

function researcher(auth?: ServiceAuthContext): Researcher {
  const accountId = auth?.actor.accountId;
  if (auth?.actor.type !== 'researcher' || !accountId || accountId.toLowerCase() !== auth.accountId?.toLowerCase()) {
    throw new ProblemException('caller_not_allowed');
  }
  return { type: 'researcher', accountId: accountId.toLowerCase() };
}

function pagination(limit: string | undefined, cursor: string | undefined) {
  const size = limit === undefined ? 50 : Number(limit);
  if (!Number.isInteger(size) || size < 1 || size > 200) return validation('limit');
  if (cursor === undefined) return { size, offset: undefined };
  if (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{1,16}$/.test(cursor)) return validation('cursor');
  const version = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!/^[1-9][0-9]*$/.test(version) || Number(version) > 2147483647) return validation('cursor');
  return { size, offset: Number(version) };
}

@Controller('projects/:projectId/manuscript')
@UseGuards(ServiceAuthGuard)
@InternalCallers('gateway')
export class RevisionsController {
  constructor(@Inject(RevisionsService) private readonly service: RevisionsService) {}

  @Post()
  initialize(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
  ) {
    const input = object(body);
    if (input.initMode !== 'Default' && input.initMode !== 'Blank') return validation('initMode');
    return this.service.initialize(
      requestScope(auth, id),
      researcher(auth),
      key,
      input.initMode,
      input.compiler === undefined ? 'pdflatex' : compiler(input.compiler),
    );
  }

  @Get()
  async read(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    const row = await this.service.read(requestScope(auth, id));
    reply.header('etag', formatEtag(row.rowVersion));
    return row;
  }

  @Patch()
  async update(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    const input = object(body);
    if (input.mainFile === undefined && input.compiler === undefined) return validation('body');
    const updated = await this.service.update(requestScope(auth, id), researcher(auth), ifMatch, {
      mainFile: input.mainFile === undefined ? undefined : path(input.mainFile, 'mainFile'),
      compiler: input.compiler === undefined ? undefined : compiler(input.compiler),
    });
    reply.header('etag', formatEtag(updated.rowVersion));
    return updated;
  }

  @Post('revisions')
  commit(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
  ) {
    const { changes, baseRevisionId, message } = revisionInput(body);
    return this.service.commit(requestScope(auth, id), researcher(auth), key, changes, {
      baseRevisionId,
      message,
      source: 'direct_edit',
    });
  }

  @Get('revisions')
  revisions(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    const { size, offset } = pagination(limit, cursor);
    return this.service.revisions(requestScope(auth, id), size, offset);
  }

  @Get('revisions/:revisionId')
  revision(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Param('revisionId') revisionId: string,
  ) {
    return this.service.revision(requestScope(auth, id), uuid(revisionId, 'revisionId'));
  }

  @Get('files')
  files(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Query('revisionId') revisionId?: string,
  ) {
    return this.service.files(
      requestScope(auth, id),
      revisionId === undefined ? undefined : uuid(revisionId, 'revisionId'),
    );
  }

  @Get('files/:fileId/content')
  async content(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Param('fileId') fileId: string,
    @Query('revisionId') revisionId: string | undefined,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    const file = await this.service.content(
      requestScope(auth, id),
      uuid(fileId, 'fileId'),
      revisionId === undefined ? undefined : uuid(revisionId, 'revisionId'),
    );
    reply.header('etag', `"${file.hash}"`);
    return new StreamableFile(file.bytes, { type: file.mediaType });
  }
}

@Controller('internal/projects/:projectId/manuscript')
@UseGuards(ServiceAuthGuard)
export class InternalRevisionsController {
  constructor(@Inject(RevisionsService) private readonly service: RevisionsService) {}

  @Post('context-bundle')
  @HttpCode(200)
  @InternalCallers('agent-core')
  bundle(@Param('projectId') id: string, @ServiceAuth() auth: ServiceAuthContext | undefined, @Body() body: unknown) {
    const { paths = [] } = object(body);
    if (!Array.isArray(paths)) return validation('paths');
    return this.service.contextBundle(
      auth,
      uuid(id, 'projectId'),
      paths.map((name, index) => path(name, `paths.${index}`)),
    );
  }

  @Post('manual-submission-revisions')
  @InternalCallers('planning')
  manual(
    @Param('projectId') id: string,
    @ServiceAuth() auth: ServiceAuthContext | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
  ) {
    const scope = requestScope(auth, id);
    const { submittedBy, changes, taskId, artifactVersionIds } = manualInput(body, scope.accountId);
    return this.service.commit(scope, submittedBy, key, changes, {
      taskId,
      artifactVersionIds,
      source: 'manual_submission',
    });
  }
}
