// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// API công khai của project (docs/api-design/paths/07-workspace-and-project.yaml), gateway gọi bằng token Researcher.
// Đường dẫn như hợp đồng, không có /api/v1: tiền tố thuộc gateway.

import { Body, Controller, Delete, Get, Headers, HttpCode, Inject, Param, Patch, Post, Query, Res, UseFilters } from '@nestjs/common';
import { ApprovalEndpoint, formatEtag, InternalCallers, ServiceAuth, type ServiceAuthContext } from '@sires/platform';
import { researcherCaller } from './caller';
import { ProjectProblemFilter } from './problem.filter';
import {
  contextVersionCreateSchema,
  parseInput,
  parseProjectListQuery,
  pathId,
  projectCreateSchema,
  projectUpdateSchema,
} from './project-input';
import type { ResearchContextVersion, ResearchProject } from './project-view';
import { type ProjectPage, ProjectsService } from './projects.service';

/** Phần của reply Fastify mà controller dùng. */
interface Reply {
  header(name: string, value: string): unknown;
}

/** Base path công khai của API (docs/api-design/README.md), cho header Location. */
const PUBLIC_BASE_PATH = '/api/v1';

@Controller('projects')
@InternalCallers('gateway')
@UseFilters(ProjectProblemFilter)
export class ProjectsController {
  constructor(@Inject(ProjectsService) private readonly projects: ProjectsService) {}

  @Get()
  listProjects(@ServiceAuth() auth: ServiceAuthContext, @Query() query: unknown): Promise<ProjectPage> {
    return this.projects.list(researcherCaller(auth), parseProjectListQuery(query));
  }

  @Post()
  async createProject(
    @ServiceAuth() auth: ServiceAuthContext,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Reply,
  ): Promise<ResearchProject> {
    const caller = researcherCaller(auth);
    const project = await this.projects.create(caller, parseInput(projectCreateSchema, body), { key, body });
    reply.header('location', `${PUBLIC_BASE_PATH}/projects/${project.id}`);
    return withEtag(reply, project);
  }

  @Get(':projectId')
  async getProject(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Res({ passthrough: true }) reply: Reply,
  ): Promise<ResearchProject> {
    return withEtag(reply, await this.projects.get(researcherCaller(auth), pathId(projectId)));
  }

  @Patch(':projectId')
  async updateProject(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Reply,
  ): Promise<ResearchProject> {
    const caller = researcherCaller(auth);
    const patch = parseInput(projectUpdateSchema, body);
    return withEtag(reply, await this.projects.update(caller, pathId(projectId), patch, ifMatch));
  }

  @Delete(':projectId')
  @ApprovalEndpoint()
  deleteProject(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ResearchProject> {
    return this.projects.softDelete(researcherCaller(auth), pathId(projectId), key);
  }

  @Post(':projectId/archive')
  @HttpCode(200)
  @ApprovalEndpoint()
  archiveProject(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ResearchProject> {
    return this.projects.archive(researcherCaller(auth), pathId(projectId), key);
  }

  @Post(':projectId/unarchive')
  @HttpCode(200)
  unarchiveProject(@ServiceAuth() auth: ServiceAuthContext, @Param('projectId') projectId: string): Promise<ResearchProject> {
    return this.projects.unarchive(researcherCaller(auth), pathId(projectId));
  }

  @Post(':projectId/restore')
  @HttpCode(200)
  restoreProject(@ServiceAuth() auth: ServiceAuthContext, @Param('projectId') projectId: string): Promise<ResearchProject> {
    return this.projects.restore(researcherCaller(auth), pathId(projectId));
  }

  @Get(':projectId/context-versions')
  listContextVersions(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
  ): Promise<{ items: ResearchContextVersion[] }> {
    return this.projects.listContextVersions(researcherCaller(auth), pathId(projectId));
  }

  @Post(':projectId/context-versions')
  createContextVersion(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
  ): Promise<ResearchContextVersion> {
    const caller = researcherCaller(auth);
    const input = parseInput(contextVersionCreateSchema, body);
    return this.projects.createContextVersion(caller, pathId(projectId), input, { key, body });
  }

  @Get(':projectId/context-versions/:contextVersionId')
  getContextVersion(
    @ServiceAuth() auth: ServiceAuthContext,
    @Param('projectId') projectId: string,
    @Param('contextVersionId') contextVersionId: string,
  ): Promise<ResearchContextVersion> {
    return this.projects.getContextVersion(researcherCaller(auth), pathId(projectId), pathId(contextVersionId));
  }
}

function withEtag(reply: Reply, project: ResearchProject): ResearchProject {
  reply.header('etag', formatEtag(project.rowVersion));
  return project;
}
