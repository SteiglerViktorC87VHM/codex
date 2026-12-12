import type { StoreActor } from '../store-team/store-access.service';
import { listPage } from '../../config/list-page';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseUUIDPipe,
  UseGuards,
  Request,
  Query,
} from '@nestjs/common';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('user')
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Post()
  create(@Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('purchased-stores')
  getPurchasedStores(@Request() req) {
    return this.userService.getPurchasedStores(req.user.userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch('change-password')
  async changePassword(
    @Request() req,
    @Body() body: { currentPassword: string; newPassword: string },
  ) {
    return this.userService.changePassword(
      req.user.userId,
      body.currentPassword,
      body.newPassword,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.STORE_OWNER)
  @Get()
  findAll(
    @Request() req,
    @Query('storeId') storeId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.userService.findAll(
      req.user,
      { storeId, search },
      listPage(page, limit),
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user: StoreActor },
  ) {
    return this.userService.findOne(id, req.user);
  }

  // ============================================================================
  // ADMIN VÉGPONTOK (Csak Admin férhet hozzá, bármit szerkeszthet)
  // ============================================================================

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Patch(':id/admin-update')
  adminUpdate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { username?: string; role?: Role },
  ) {
    return this.userService.updateByAdmin(id, body.username, body.role);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Delete(':id/admin-delete')
  adminRemove(@Param('id', ParseUUIDPipe) id: string) {
    return this.userService.removeByAdmin(id);
  }

  // ============================================================================
  // USER VÉGPONTOK (Saját profil frissítése és törlése)
  // ============================================================================

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch('preferences')
  updatePreferences(@Request() req, @Body('preferences') preferences: any) {
    return this.userService.updatePreferences(req.user.userId, preferences);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateUserDto: UpdateUserDto,
    @Request() req: { user: StoreActor },
  ) {
    return this.userService.update(id, updateUserDto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Request() req) {
    return this.userService.remove(id, req.user);
  }
}
