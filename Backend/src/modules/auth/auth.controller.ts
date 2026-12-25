import { AuthRateLimitGuard } from './guards/auth-rate-limit.guard';
import {
  Controller,
  Post,
  Get,
  Header,
  HttpCode,
  Body,
  Query,
  Req,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginAuditService } from './login-audit.service';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { Roles } from './decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';

import type { Request } from 'express';
import type { AccessTokenRequest } from './access-token-session';

export class LoginDto {
  email!: string;
  password!: string;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly loginAuditService: LoginAuditService,
  ) {}

  @Post('login')
  @Header('Cache-Control', 'no-store')
  @UseGuards(AuthRateLimitGuard)
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string', example: 'owner@example.com' },
        password: { type: 'string', example: 'password123' },
      },
      required: ['email', 'password'],
    },
  })
  async login(@Body() body: unknown, @Req() req: Request) {
    const input = typeof body === 'object' && body !== null ? body : {};
    const email =
      'email' in input && typeof input.email === 'string'
        ? input.email.trim()
        : '';
    const password =
      'password' in input && typeof input.password === 'string'
        ? input.password
        : '';

    const user = await this.authService.validateUser(email, password);

    if (!user) {
      await this.loginAuditService.recordLoginAttempt({
        req,
        attemptedEmail: email,
        success: false,
        failureReason: 'INVALID_CREDENTIALS',
      });
      throw new UnauthorizedException('Sajnos rossz az email vagy a jelszó!');
    }

    await this.loginAuditService.recordLoginAttempt({
      req,
      attemptedEmail: user.email || email,
      user,
      success: true,
    });

    return this.authService.login(user);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  async logout(@Req() req: AccessTokenRequest): Promise<void> {
    if (!req.accessTokenSession) throw new UnauthorizedException();
    await this.authService.logout(req.accessTokenSession);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @Get('login-logs')
  getLoginLogs(
    @Query('search') search?: string,
    @Query('ip') ip?: string,
    @Query('city') city?: string,
    @Query('success') success?: string,
    @Query('limit') limit?: string,
  ) {
    return this.loginAuditService.findAllForAdmin({
      search,
      ip,
      city,
      success,
      limit: limit ? Number(limit) : 200,
    });
  }
}
