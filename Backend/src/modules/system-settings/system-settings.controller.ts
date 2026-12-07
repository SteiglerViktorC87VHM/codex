import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  UseGuards,
  Header,
} from '@nestjs/common';
import { SystemSettingsService } from './system-settings.service';
import { Role } from '../user/enum/role.enum';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

@Controller('system-settings')
export class SystemSettingsController {
  constructor(private readonly systemSettingsService: SystemSettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async getSettings() {
    return await this.systemSettingsService.getSettings();
  }

  @Patch()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  async updateSettings(
    @Body()
    body: {
      maintenance_mode?: boolean;
      maintenance_message?: string;
      allow_new_stores?: boolean;
      cart_reservation_minutes?: number;
      marketing_cooldown_days?: number;
    },
  ) {
    return await this.systemSettingsService.updateSettings(body);
  }

  @Post('cache/clear')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  async clearCache() {
    return await this.systemSettingsService.clearCache();
  }
}
