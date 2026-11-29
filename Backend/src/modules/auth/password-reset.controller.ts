import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AuthRateLimitGuard } from './guards/auth-rate-limit.guard';
import { PasswordResetService } from './password-reset.service';

@Controller('auth/password-reset')
@UseGuards(AuthRateLimitGuard)
export class PasswordResetController {
  constructor(private readonly resets: PasswordResetService) {}

  @Post('request')
  @HttpCode(202)
  request(@Body('email') email: unknown) {
    void this.resets.request(email);
    return { accepted: true };
  }

  @Post('confirm')
  @HttpCode(200)
  confirm(@Body('token') token: unknown, @Body('password') password: unknown) {
    return this.resets.confirm(token, password);
  }
}
