import type { StoreActor } from '../store-team/store-access.service';
import { Controller, Get, Param, UseGuards, ParseUUIDPipe, Request } from '@nestjs/common';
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
  ) {
    return this.analyticsService.getStoreAnalytics(storeId, req.user);
  }

  // --- 2. SZUPERADMIN (PLATFORM) VÉGPONT ---
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Get('platform')
  async getPlatformAnalytics() {
    return this.analyticsService.getPlatformAnalytics();
  }

  }


