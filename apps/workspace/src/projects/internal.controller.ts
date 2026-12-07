// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Operation nội bộ của project (docs/api-design/internal/workspace.yaml); x-callers khai ở từng operation.

import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { InternalCallers, ServiceAuth, type ServiceAuthContext } from '@sires/platform';
import { researcherCaller } from './caller';
import { InternalProjectsService, type ProjectContextBundle, type ProjectDirectory, type SearchHits } from './internal-projects.service';
import { parseInput, pathId, searchQuerySchema } from './project-input';

@Controller('internal')
export class InternalController {
  constructor(@Inject(InternalProjectsService) private readonly projects: InternalProjectsService) {}

  @Get('projects/:projectId/context-bundle')
  @InternalCallers('agent-core', 'planning')
  getProjectContextBundle(@ServiceAuth() auth: ServiceAuthContext, @Param('projectId') projectId: string): Promise<ProjectContextBundle> {
    return this.projects.contextBundle(auth, pathId(projectId));
  }

  @Get('accounts/:accountId/project-directory')
  @InternalCallers('agent-core')
  getProjectDirectory(@ServiceAuth() auth: ServiceAuthContext, @Param('accountId') accountId: string): Promise<ProjectDirectory> {
    return this.projects.directory(auth, pathId(accountId));
  }

  @Get('search')
  @InternalCallers('gateway')
  searchWorkspace(@ServiceAuth() auth: ServiceAuthContext, @Query() query: unknown): Promise<SearchHits> {
    return this.projects.search(researcherCaller(auth), parseInput(searchQuerySchema, query));
  }
}
