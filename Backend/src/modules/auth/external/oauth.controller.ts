import type { EntityManager } from 'typeorm';
import type { User } from '../../user/entities/user.entity';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from '../auth.service';
import type { AccessTokenRequest } from '../access-token-session';
import { AuthRateLimitGuard } from '../guards/auth-rate-limit.guard';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { LoginAuditService } from '../login-audit.service';
import { OAuthService } from './oauth.service';

type AccountRequest = AccessTokenRequest & { user: { userId: string } };
const input = (body: unknown): Record<string, unknown> =>
  body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};

@Controller('auth/external')
export class OAuthController {
  constructor(
    private readonly oauth: OAuthService,
    private readonly auth: AuthService,
    private readonly audit: LoginAuditService,
  ) {}

  @Get('providers')
  @Header('Cache-Control', 'no-store')
  providers() {
    return { providers: this.oauth.enabled() };
  }

  @Post(':provider/start')
  @UseGuards(AuthRateLimitGuard)
  @Header('Cache-Control', 'no-store')
  start(@Param('provider') provider: string, @Body() body: unknown) {
    return this.oauth.begin(provider, input(body));
  }

  @Post(':provider/complete')
  @UseGuards(AuthRateLimitGuard)
  @Header('Cache-Control', 'no-store')
  async complete(
    @Param('provider') provider: string,
    @Body() body: unknown,
    @Req() req: AccessTokenRequest,
  ) {
    try {
      const result = await this.oauth.complete(provider, input(body));
      if (!result.user)
        return { verification: result.verification, returnTo: result.returnTo };
      return await this.loginResult(
        result.user,
        result.returnTo,
        req,
        provider,
      );
    } catch (error) {
      await this.auditFailure(req, provider, 'login');
      throw error;
    }
  }

  @Post(':provider/email')
  @UseGuards(AuthRateLimitGuard)
  @Header('Cache-Control', 'no-store')
  email(@Param('provider') provider: string, @Body() body: unknown) {
    return this.oauth.sendEmail(provider, input(body));
  }

  @Post(':provider/email/verify')
  @UseGuards(AuthRateLimitGuard)
  @Header('Cache-Control', 'no-store')
  async verifyEmail(
    @Param('provider') provider: string,
    @Body() body: unknown,
    @Req() req: AccessTokenRequest,
  ) {
    try {
      const { user, returnTo } = await this.oauth.verifyEmail(
        provider,
        input(body),
      );
      return await this.loginResult(user, returnTo, req, provider);
    } catch (error) {
      await this.auditFailure(req, provider, 'login');
      throw error;
    }
  }

  private async loginResult(
    user: Parameters<AuthService['login']>[0],
    returnTo: string | null,
    req: AccessTokenRequest,
    provider: string,
  ) {
    const session = await this.auth.login(user);
    await this.audit.recordLoginAttempt({
      req,
      user,
      success: true,
      external: { action: 'login', provider },
    });
    return { ...session, returnTo };
  }

  private async auditFailure(
    req: AccessTokenRequest,
    provider: string,
    action: 'login' | 'link' | 'unlink',
    userId?: string,
  ) {
    await this.audit.recordLoginAttempt({
      req,
      user: userId ? { id: userId } : undefined,
      success: false,
      failureReason: 'EXTERNAL_AUTH_FAILED',
      external: { action, provider },
    });
  }

  @Get('connections')
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  async connections(@Req() req: AccountRequest) {
    return { connections: await this.oauth.connections(req.user.userId) };
  }

  @Post(':provider/link')
  @UseGuards(JwtAuthGuard, AuthRateLimitGuard)
  @Header('Cache-Control', 'no-store')
  startLink(
    @Param('provider') provider: string,
    @Body() body: unknown,
    @Req() req: AccountRequest,
  ) {
    return this.oauth.begin(provider, input(body), this.recent(req));
  }

  @Post(':provider/link/complete')
  @UseGuards(JwtAuthGuard, AuthRateLimitGuard)
  @Header('Cache-Control', 'no-store')
  async completeLink(
    @Param('provider') provider: string,
    @Body() body: unknown,
    @Req() req: AccountRequest,
  ) {
    try {
      const { returnTo } = await this.oauth.complete(
        provider,
        input(body),
        this.recent(req),
      );
      return { returnTo };
    } catch (error) {
      await this.auditFailure(req, provider, 'link', req.user.userId);
      throw error;
    }
  }

  @Delete('connections/:provider')
  @UseGuards(JwtAuthGuard, AuthRateLimitGuard)
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  async unlink(
    @Param('provider') provider: string,
    @Req() req: AccountRequest,
  ) {
    try {
      await this.oauth.unlink(this.recent(req), provider);
    } catch (error) {
      await this.auditFailure(req, provider, 'unlink', req.user.userId);
      throw error;
    }
  }

  private recent(req: AccountRequest) {
    const session = req.accessTokenSession;
    const age = Date.now() / 1000 - (session?.authenticatedAt ?? -Infinity);
    if (
      !session ||
      session.accountVersion === undefined ||
      age > 600 ||
      age < -30
    )
      throw new UnauthorizedException(
        'Ehhez jelentkezz be újra, majd ismételd meg a műveletet.',
      );
    return {
      id: req.user.userId,
      tokenHash: session.tokenHash,
      version: session.accountVersion,
      log: (
        manager: EntityManager,
        action: 'link' | 'unlink',
        provider: string,
        user: User,
      ) =>
        this.audit.recordLoginAttempt(
          { req, user, success: true, external: { action, provider } },
          manager,
        ),
    };
  }
}
