import type { StoreActor } from './store-access.service';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  UseGuards,
  Request,
  ParseUUIDPipe,
  Header,
  HttpCode,
} from '@nestjs/common';
import { StoreTeamService } from './store-team.service';
import { StoreAccessService } from './store-access.service';
import { CreateStoreRoleDto } from './dto/create-role.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';

@ApiTags('store-team')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard) // <-- Közös Guard bekötve
@Controller('store-team/store/:storeId')
export class StoreTeamController {
  constructor(
    private readonly storeTeamService: StoreTeamService,
    private readonly storeAccess: StoreAccessService,
  ) {}

  @Get('access/:section')
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  async checkManagementAccess(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('section') section: string,
    @Request() req: { user?: StoreActor },
  ): Promise<void> {
    await this.storeAccess.assertManagementAccess(storeId, section, req.user);
  }

  // --- SZEREPKÖRÖK VÉGPONTJAI ---
  @Get('roles')
  @RequireStorePermission('canManageTeam')
  getRoles(@Param('storeId') storeId: string) {
    return this.storeTeamService.getRoles(storeId);
  }

  @Post('roles')
  @RequireStorePermission('canManageTeam')
  createRole(
    @Param('storeId') storeId: string,
    @Body() dto: CreateStoreRoleDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.storeTeamService.createRole(storeId, dto, req.user);
  }

  @Delete('roles/:roleId')
  @RequireStorePermission('canManageTeam')
  deleteRole(
    @Param('storeId') storeId: string,
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.storeTeamService.deleteRole(storeId, roleId, req.user);
  }

  // --- CSAPATTAGOK VÉGPONTJAI ---
  @Get('members')
  @RequireStorePermission('canManageTeam')
  getMembers(@Param('storeId') storeId: string) {
    return this.storeTeamService.getMembers(storeId);
  }

  @Post('members')
  @RequireStorePermission('canManageTeam')
  inviteMember(
    @Param('storeId') storeId: string,
    @Body() dto: InviteMemberDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.storeTeamService.inviteMember(storeId, dto, req.user);
  }

  @Delete('members/:memberId')
  @RequireStorePermission('canManageTeam')
  removeMember(
    @Param('storeId') storeId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.storeTeamService.removeMember(storeId, memberId, req.user);
  }
}
