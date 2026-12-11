// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { LibraryInternal } from '@sires/contracts';
import type { ServiceTokenClient } from '@sires/platform';
import { callResearchDependency, type DependencyScope } from './knowledge.client';

type Lookup = LibraryInternal.operations['lookupReferences'];
type LookupRequest = NonNullable<Lookup['requestBody']>['content']['application/json'];
type LookupResponse = Lookup['responses'][200]['content']['application/json'];

export interface LibraryClient {
  lookupReferences(input: LookupRequest, scope?: DependencyScope): Promise<LookupResponse>;
}

export class HttpLibraryClient implements LibraryClient {
  constructor(
    private readonly tokenClient: Pick<ServiceTokenClient, 'fetch'>,
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
  ) {}

  lookupReferences(input: LookupRequest, scope?: DependencyScope): Promise<LookupResponse> {
    return callResearchDependency(
      this.tokenClient, 'library', this.baseUrl, '/internal/references/lookup', 'lookupReferences', input, this.timeoutMs, scope,
    );
  }
}
