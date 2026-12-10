// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { mockEnabled } from './mock-enabled';

// Demo session of the MSW mock (PID-00013), without a gateway: sign-in stores an expiry in sessionStorage, so the
// session survives a reload of the same tab and ends on sign-out or when the tab closes. getSession and getMe answer
// 401 without it (shell/mock/session.ts).

const SESSION_KEY = 'sires.mock.expiresAt';
const SESSION_DURATION_MS = 12 * 60 * 60 * 1000;

export function isMockMode(): boolean {
  return mockEnabled && (import.meta.env.MODE === 'mock' || import.meta.env.VITE_SIRES_MOCK === '1');
}

export function startMockSession(): void {
  sessionStorage.setItem(SESSION_KEY, String(Date.now() + SESSION_DURATION_MS));
}

export function endMockSession(): void {
  sessionStorage.removeItem(SESSION_KEY);
}

export function getMockSessionExpiry(): number | undefined {
  const expiresAt = Number(sessionStorage.getItem(SESSION_KEY));
  return expiresAt > Date.now() ? expiresAt : undefined;
}
