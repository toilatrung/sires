// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { type DynamicModule, Inject, Module, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { CLOCK, type Clock } from './clock';
import { InternalProjectsService } from './internal-projects.service';
import { InternalController } from './internal.controller';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

/** Media type của updateProject trong hợp đồng; Fastify mặc định chỉ đọc application/json. */
const MERGE_PATCH = 'application/merge-patch+json';

/** Phần của Fastify mà module dùng. */
interface ContentTypeParsers {
  hasContentTypeParser(contentType: string): boolean;
  addContentTypeParser(contentType: string, options: { parseAs: 'string' }, parser: unknown): void;
  getDefaultJsonParser(onProtoPoisoning: 'error', onConstructorPoisoning: 'error'): unknown;
}

export interface ProjectsModuleOptions {
  /** Nguồn thời gian; mặc định đồng hồ hệ thống. */
  clock?: Clock;
}

/** Project, vòng đời và Research Context (PID-00044). Cần DatabaseModule, WorkspaceAuthModule và module cấp ACTIVE_WORKFLOWS ở module gốc. */
@Module({})
export class ProjectsModule implements OnModuleInit {
  constructor(@Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost) {}

  static forRoot(options: ProjectsModuleOptions = {}): DynamicModule {
    return {
      module: ProjectsModule,
      controllers: [ProjectsController, InternalController],
      providers: [{ provide: CLOCK, useValue: options.clock ?? (() => new Date()) }, ProjectsService, InternalProjectsService],
    };
  }

  onModuleInit(): void {
    const fastify = this.adapterHost.httpAdapter.getInstance<ContentTypeParsers>();
    if (fastify.hasContentTypeParser(MERGE_PATCH)) return;
    fastify.addContentTypeParser(MERGE_PATCH, { parseAs: 'string' }, fastify.getDefaultJsonParser('error', 'error'));
  }
}
