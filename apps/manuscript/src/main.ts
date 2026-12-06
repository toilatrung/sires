// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { createServiceApp } from '@sires/platform';
import { AppModule } from './app.module';
import { manifest } from './manifest';
import { loadBlobConfig } from './revisions/blob-store';
import { configureManuscriptHttp } from './revisions/manuscript-http';

async function bootstrap(): Promise<void> {
  const { maxBytes } = loadBlobConfig();
  const app = await createServiceApp(AppModule, manifest);
  configureManuscriptHttp(app, maxBytes);
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? manifest.port), '0.0.0.0');
}

void bootstrap();
