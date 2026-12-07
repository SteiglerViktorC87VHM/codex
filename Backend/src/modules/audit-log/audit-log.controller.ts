import type { StoreActor } from '../store-team/store-access.service';
// src/modules/audit-log/audit-log.controller.ts
import {
  Controller,
  Get,
  Param,
  Query,
  Request,
  UseGuards,
  ParseUUIDPipe,
  Header,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuditLogService } from './audit-log.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';

@ApiTags('audit-logs')
@Controller('audit-logs')
@ApiBearerAuth()
export class AuditLogController {
  constructor(private readonly auditLogService: AuditLogService) {}

  // Bolt owner és jogosult csapattagok (valamint ADMIN) nézhetik a bolt naplóját
  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @RequireStorePermission('canViewAuditLogs')
  @Header('Cache-Control', 'no-store')
  @Get('store/:storeId')
  findByStore(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query('actorUserId') actorUserId?: string,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('limit') limit?: string,
    @Request() req?: { user?: StoreActor },
  ) {
    return this.auditLogService.findByStore(storeId, req?.user, {
      actorUserId,
      action,
      entityType,
      limit: limit ? Number(limit) : 150,
    });
  }

  // Globális ADMIN: minden bolt vagy szűrt bolt naplója
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Header('Cache-Control', 'no-store')
  @Get('admin')
  findAllForAdmin(
    @Query('storeId') storeId?: string,
    @Query('actorUserId') actorUserId?: string,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('limit') limit?: string,
    @Query('includeStores') includeStores?: string,
  ) {
    return this.auditLogService.findAll({
      storeId,
      includeStores: includeStores !== 'false',
      actorUserId,
      action,
      entityType,
      limit: limit ? Number(limit) : 150,
    });
  }
}
