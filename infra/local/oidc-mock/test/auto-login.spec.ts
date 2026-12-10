// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Đăng nhập tự động của launcher local (pnpm mock:oidc): mock trên loopback hoàn tất tương tác đăng nhập bằng tài
// khoản mẫu đầu tiên cho đúng client đã cấu hình, không hiện form. Ca chặn (staging, ngoài loopback) ở config.spec.ts.

import * as oidc from 'openid-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startMock, type StartedMock } from '../src/main.js';
import { Browser, freePort } from './browser.js';

const CLIENT_ID = 'sires-gateway-local';
const CLIENT_SECRET = 'sires-local-gateway-secret';
const CALLBACK = 'http://localhost:5173/api/v1/auth/callback';

let mock: StartedMock;
let issuer: string;
let config: oidc.Configuration;

beforeAll(async () => {
  const port = await freePort();
  issuer = `http://127.0.0.1:${port}`;
  mock = await startMock({
    env: { OIDC_MOCK_ENV: 'local', OIDC_MOCK_ISSUER: issuer, OIDC_MOCK_PORT: String(port) },
    sink: () => {},
    host: '127.0.0.1',
    autoLoginClientId: CLIENT_ID,
  });
  config = await oidc.discovery(new URL(issuer), CLIENT_ID, undefined, oidc.ClientSecretBasic(CLIENT_SECRET), {
    execute: [oidc.allowInsecureRequests],
  });
});

afterAll(async () => {
  await mock?.close();
});

describe('đăng nhập tự động trên loopback', () => {
  it('authorize về thẳng callback, không có form, token mang sub của tài khoản mẫu A', async () => {
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: CALLBACK,
      scope: 'openid profile email',
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
    });
    const visit = await new Browser(new URL(issuer).origin).request(url);
    expect(visit.kind).toBe('redirect');
    if (visit.kind !== 'redirect') return;
    expect(`${visit.url.origin}${visit.url.pathname}`).toBe(CALLBACK);
    const tokens = await oidc.authorizationCodeGrant(config, visit.url, {
      pkceCodeVerifier: verifier,
      expectedNonce: nonce,
      expectedState: state,
    });
    expect(tokens.claims()?.sub).toBe('sires-mock-a');
  });

  it('mọi phản hồi ghi nguồn mock trong header', async () => {
    const res = await fetch(`${issuer}/health`);
    expect(res.headers.get('x-sires-api-source')).toBe('mock');
    expect(res.headers.get('x-sires-auth-provider')).toBe('oidc-mock');
  });
});
