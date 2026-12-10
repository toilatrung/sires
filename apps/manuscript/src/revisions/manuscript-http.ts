// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { constants } from 'node:buffer';
import type { createServiceApp } from '@sires/platform';

/** Routes whose JSON body carries file contents: `commitManuscriptChanges`, `createRevisionFromManualSubmission`. */
const FILE_CONTENT_ROUTES: readonly string[] = [
  '/projects/:projectId/manuscript/revisions',
  '/internal/projects/:projectId/manuscript/manual-submission-revisions',
];

/**
 * Body limit of the file-content routes. H9 limits each file and the contract does not limit how many files one request
 * carries, so the HTTP layer sets no product limit on the whole body: the service answers `413 payload_too_large` for a
 * file over `MANUSCRIPT_MAX_FILE_BYTES` before it writes anything. The ceiling left is technical: the JSON parser reads
 * the body as one string, and a body of at most this many bytes always fits in one.
 */
export const FILE_CONTENT_BODY_LIMIT = constants.MAX_STRING_LENGTH;

export function configureManuscriptHttp(app: Awaited<ReturnType<typeof createServiceApp>>): void {
  const adapter = app.getHttpAdapter().getInstance();
  adapter.addHook('onRoute', (route: { url: string; method: string | string[]; bodyLimit?: number }) => {
    if (route.method === 'POST' && FILE_CONTENT_ROUTES.includes(route.url)) {
      route.bodyLimit = FILE_CONTENT_BODY_LIMIT;
    }
  });
  adapter.addContentTypeParser(
    'application/merge-patch+json',
    { parseAs: 'string' },
    adapter.getDefaultJsonParser('error', 'error'),
  );
}
