// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import type { Fixtures, Schemas } from './types';

type Project = Schemas['ResearchProject'];
type Context = Schemas['ResearchContextVersion'];

interface MockProjects {
  rows: Project[];
  initialContexts: Map<string, Context>;
}

let stores = new WeakMap<Fixtures, MockProjects>();

export function mockProjects(fixtures: Fixtures): MockProjects {
  let store = stores.get(fixtures);
  if (!store) {
    store = { rows: structuredClone([...(fixtures.ResearchProject ?? [])]), initialContexts: new Map() };
    stores.set(fixtures, store);
  }
  return store;
}

export function resetMockProjects(): void {
  stores = new WeakMap();
}
