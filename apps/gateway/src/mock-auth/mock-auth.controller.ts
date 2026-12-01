// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MOCK_AUTH_OPTIONS, type MockAuthOptions } from './mock-auth.config';
import { MockAuthService } from './mock-auth.service';

interface Request {
  url: string;
  headers: Record<string, string | string[] | undefined>;
}
interface Reply {
  header(name: string, value: string | string[]): Reply;
  code(status: number): Reply;
  redirect(url: string): Reply;
  send(body?: unknown): Reply;
}
function cookie(req: Request, name: string): string {
  const value = req.headers['cookie'];
  if (typeof value !== 'string') return '';
  return (
    value
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? ''
  );
}
const pendingCookie = (id: string, maxAge = 300) =>
  `sires_login=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
const sessionCookie = (id: string, maxAge = 43200) =>
  `sires_session=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

// Both aliases share the exact same session handling. The canonical callback uses /api/v1.
@Controller(['api/v1', ''])
export class MockAuthController {
  constructor(
    @Inject(MockAuthService) private readonly auth: MockAuthService,
    @Inject(MOCK_AUTH_OPTIONS) private readonly options: MockAuthOptions,
  ) {}

  private headers(reply: Reply) {
    reply.header('X-SIRes-Data-Store', 'postgresql');
    reply
      .header('Cache-Control', 'no-store')
      .header('X-SIRes-API-Source', 'mock')
      .header('X-SIRes-Auth-Provider', 'eTroyOne Mock');
  }

  @Get('auth/login')
  async login(@Query('returnTo') returnTo: unknown, @Res() reply: Reply) {
    this.headers(reply);
    try {
      const result = await this.auth.start(returnTo);
      return reply.header('Set-Cookie', pendingCookie(result.id)).code(302).redirect(result.url);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      return reply.code(302).redirect(`${this.options.appOrigin}/sign-in?error=oidc_unavailable`);
    }
  }

  @Get('auth/callback')
  async callback(@Req() req: Request, @Res() reply: Reply) {
    this.headers(reply);
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    try {
      const result = await this.auth.complete(cookie(req, 'sires_login'), query);
      return reply
        .header('Set-Cookie', [pendingCookie('', 0), sessionCookie(result.sessionId)])
        .code(302)
        .redirect(`${this.options.appOrigin}${result.returnTo}`);
    } catch {
      return reply
        .header('Set-Cookie', pendingCookie('', 0))
        .code(302)
        .redirect(`${this.options.appOrigin}/sign-in?error=login_failed`);
    }
  }

  @Get('auth/session')
  async session(@Req() req: Request, @Res() reply: Reply) {
    this.headers(reply);
    const id = cookie(req, 'sires_session');
    const session = await this.auth.session(id, true);
    return reply.header('Set-Cookie', sessionCookie(id)).send({
      accountId: session.account.id,
      expiresAt: new Date(session.expiresAt).toISOString(),
      csrfToken: session.csrfToken,
    });
  }

  @Get('me')
  async me(@Req() req: Request, @Res() reply: Reply) {
    this.headers(reply);
    const session = await this.auth.session(cookie(req, 'sires_session'), false);
    return reply.header('ETag', `"${session.account.rowVersion}"`).send(session.account);
  }

  @Post('auth/logout')
  async logout(@Req() req: Request, @Body('csrfToken') formToken: unknown, @Res() reply: Reply) {
    this.headers(reply);
    if (req.headers['origin'] !== this.options.appOrigin || req.headers['sec-fetch-site'] === 'cross-site')
      throw new ForbiddenException();
    const isForm = typeof req.headers['content-type'] === 'string' &&
      req.headers['content-type'].split(';')[0] === 'application/x-www-form-urlencoded';
    const csrf = isForm ? formToken : req.headers['x-csrf-token'];
    const result = await this.auth.logout(cookie(req, 'sires_session'), typeof csrf === 'string' ? csrf : '');
    if (!result) throw new ForbiddenException();
    reply.header('Set-Cookie', [sessionCookie('', 0), pendingCookie('', 0)]);
    return isForm ? reply.code(303).redirect('/sign-in') : reply.code(204).send();
  }
}
