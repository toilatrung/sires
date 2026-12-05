// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { Inject, Injectable, UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import * as oidc from 'openid-client';
import { MOCK_AUTH_OPTIONS, safeReturnTo, type MockAuthOptions } from './mock-auth.config';
import { MockAuthStore } from './mock-auth.store';

const IDLE_MS = 12 * 60 * 60 * 1000;
const LOGIN_MS = 5 * 60 * 1000;
const opaque = () => randomBytes(32).toString('base64url');
const key = (value: string) => createHash('sha256').update(value).digest('hex');
interface PendingLogin {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
  expiresAt: number;
}
interface Account {
  id: string;
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
  authIdentity: { issuer: string; subject: string };
  profile: { displayName: string; email?: string };
  preferences: {
    uiLanguage: 'vi';
    defaultAgentLanguage: 'vi';
    includeResearchFieldInContext: false;
    timezone: string;
    debugMode: false;
  };
  setup: { hasValidProviderConnection: false; hasEmbeddingSettings: false };
}
interface Session {
  account: Account;
  csrfToken: string;
  expiresAt: number;
  accessExpiresAt: number;
  accessToken: string;
  idToken: string;
  refreshToken?: string;
}

@Injectable()
export class MockAuthService {
  private readonly configuration: oidc.Configuration;
  private readonly now: () => number;

  constructor(
    @Inject(MOCK_AUTH_OPTIONS) private readonly options: MockAuthOptions,
    @Inject(MockAuthStore) private readonly store: MockAuthStore,
  ) {
    this.now = options.now ?? Date.now;
    // Static metadata keeps startup independent of provider availability.
    this.configuration = new oidc.Configuration(
      {
        issuer: options.issuer,
        authorization_endpoint: `${options.issuer}/authorize`,
        token_endpoint: `${options.issuer}/token`,
        userinfo_endpoint: `${options.issuer}/userinfo`,
        jwks_uri: `${options.issuer}/jwks`,
        revocation_endpoint: `${options.issuer}/revoke`,
      },
      options.clientId,
      undefined,
      oidc.ClientSecretBasic(options.clientSecret),
    );
    oidc.allowInsecureRequests(this.configuration);
    oidc.enableNonRepudiationChecks(this.configuration);
    this.configuration.timeout = 3;
  }

  async start(returnTo: unknown) {
    await this.store.sweep(this.now());
    try {
      const response = await fetch(`${this.options.issuer}/jwks`, {
        signal: AbortSignal.timeout(3000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error('provider unavailable');
    } catch {
      throw new ServiceUnavailableException();
    }
    const id = opaque();
    const record: PendingLogin = {
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      verifier: oidc.randomPKCECodeVerifier(),
      returnTo: safeReturnTo(returnTo),
      expiresAt: this.now() + LOGIN_MS,
    };
    const url = oidc.buildAuthorizationUrl(this.configuration, {
      redirect_uri: `${this.options.appOrigin}/api/v1/auth/callback`,
      scope: 'openid profile email',
      prompt: 'login',
      state: record.state,
      nonce: record.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(record.verifier),
      code_challenge_method: 'S256',
    });
    await this.store.put('pending', key(id), record, record.expiresAt);
    return { id, url: url.href };
  }

  async complete(id: string, query: string) {
    const pending = await this.store.take<PendingLogin>('pending', key(id), this.now());
    if (!pending) throw new UnauthorizedException();
    const callback = new URL(`/api/v1/auth/callback${query}`, this.options.appOrigin);
    const tokens = await oidc.authorizationCodeGrant(this.configuration, callback, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims || !tokens.id_token) throw new UnauthorizedException();
    const stamp = new Date(this.now()).toISOString();
    const account = await this.store.account<Account>(key(JSON.stringify([claims.iss, claims.sub])), {
      id: randomUUID(),
      rowVersion: 1,
      createdAt: stamp,
      updatedAt: stamp,
      authIdentity: { issuer: claims.iss, subject: claims.sub },
      profile: {
        displayName: typeof claims['name'] === 'string' ? claims['name'] : claims.sub,
        ...(typeof claims['email'] === 'string' ? { email: claims['email'] } : {}),
      },
      preferences: {
        uiLanguage: 'vi',
        defaultAgentLanguage: 'vi',
        includeResearchFieldInContext: false,
        timezone: 'Asia/Saigon',
        debugMode: false,
      },
      setup: { hasValidProviderConnection: false, hasEmbeddingSettings: false },
    });
    const sessionId = opaque();
    const session: Session = {
      account,
      csrfToken: opaque(),
      expiresAt: this.now() + IDLE_MS,
      accessExpiresAt: this.now() + (tokens.expires_in ?? 0) * 1000,
      accessToken: tokens.access_token,
      idToken: tokens.id_token,
      ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
    };
    await this.store.put('session', key(sessionId), session, session.expiresAt);
    return { sessionId, returnTo: pending.returnTo };
  }

  async session(id: string, activity: boolean) {
    await this.store.sweep(this.now());
    const session = await this.store.locked<Session, Session | undefined>(key(id), async (current) => {
      if (!current || current.expiresAt <= this.now()) return { result: undefined };
      if (current.accessExpiresAt - 30_000 <= this.now()) {
        try {
          await this.refresh(current);
        } catch {
          return { result: undefined };
        }
      }
      if (activity) current.expiresAt = this.now() + IDLE_MS;
      return { value: current, expiresAt: current.expiresAt, result: current };
    });
    if (!session) throw new UnauthorizedException();
    return session;
  }

  private async refresh(session: Session) {
    if (!session.refreshToken) throw new UnauthorizedException();
    const tokens = await oidc.refreshTokenGrant(this.configuration, session.refreshToken);
    session.accessToken = tokens.access_token;
    session.idToken = tokens.id_token ?? session.idToken;
    session.refreshToken = tokens.refresh_token ?? session.refreshToken;
    session.accessExpiresAt = this.now() + (tokens.expires_in ?? 0) * 1000;
  }

  async logout(id: string, csrfToken: string) {
    await this.store.sweep(this.now());
    const result = await this.store.locked<Session, Session | false>(key(id), async (session) => {
      if (!session || session.expiresAt <= this.now()) throw new UnauthorizedException();
      const expected = Buffer.from(session.csrfToken);
      const received = Buffer.from(csrfToken);
      if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
        return { value: session, expiresAt: session.expiresAt, result: false };
      }
      return { result: session }; // DELETE and commit before any provider call.
    });
    if (!result) return false;
    try {
      if (result.refreshToken) await oidc.tokenRevocation(this.configuration, result.refreshToken);
    } catch {
      /* PostgreSQL session stays deleted even when the provider is down. */
    }
    return true;
  }
}
