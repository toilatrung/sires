// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { createServiceApp } from '@sires/platform';

export function configureManuscriptHttp(app: Awaited<ReturnType<typeof createServiceApp>>, maxFileBytes: number): void {
  const adapter = app.getHttpAdapter().getInstance();
  adapter.addHook('onRoute', (route: { url: string; method: string | string[]; bodyLimit?: number }) => {
    if (
      route.method === 'POST' &&
      (route.url === '/projects/:projectId/manuscript/revisions' ||
        route.url === '/internal/projects/:projectId/manuscript/manual-submission-revisions')
    ) {
      // A JSON string can use six bytes per encoded ASCII byte, plus envelope metadata.
      route.bodyLimit = maxFileBytes * 6 + 64 * 1024;
    }
  });
  adapter.addContentTypeParser(
    'application/merge-patch+json',
    { parseAs: 'string' },
    adapter.getDefaultJsonParser('error', 'error'),
  );
}
