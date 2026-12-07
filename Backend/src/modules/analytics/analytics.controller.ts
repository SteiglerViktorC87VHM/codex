import type { StoreActor } from '../store-team/store-access.service';
import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Request,
} from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';

@ApiTags('analytics')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @UseGuards(JwtAuthGuard, StorePermissionGuard)
  @Get('store/:storeId')
  @RequireStorePermission('canManageAnalytics')
  async getStoreAnalytics(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Request() req: { user?: StoreActor },
    @Query('calendar') calendar?: string,
  ) {
    return this.analyticsService.getStoreAnalytics(
      storeId,
      req.user,
      calendar === 'iso',
    );
  }

  // --- 2. SZUPERADMIN (PLATFORM) VÉGPONT ---
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Get('platform')
  async getPlatformAnalytics(@Query('calendar') calendar?: string) {
    return this.analyticsService.getPlatformAnalytics(calendar === 'iso');
  }
}
