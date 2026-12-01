// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { bootstrapService, createServiceApp } from '@sires/platform';
import { AppModule } from './app.module';
import { manifest } from './manifest';

async function main() {
  if (process.env['SIRES_AUTH_MODE'] === 'mock') {
    const app = await createServiceApp(AppModule, manifest);
    app.enableShutdownHooks();
    await app.listen(Number(process.env['PORT'] ?? manifest.port), '127.0.0.1');
    return;
  }
  await bootstrapService(AppModule, manifest);
}
void main();
