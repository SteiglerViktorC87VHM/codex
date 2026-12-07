import { listPage } from '../../config/list-page';
import {
  Controller,
  Get,
  Header,
  Patch,
  Delete,
  Param,
  Body,
  Post,
  UseGuards,
  Request,
  Query,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { NotificationService } from './notification.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  // =========================================================
  // --- 1. GLOBÁLIS VÁSÁRLÓI VÉGPONTOK (Nincs storeId) ---
  // =========================================================

  @Get('recipient-options')
  @Header('Cache-Control', 'no-store')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  listRecipientOptions(
    @Query('kind') kind: unknown,
    @Query('search') search: unknown,
    @Query('page') page: unknown,
    @Query('limit') limit: unknown,
  ) {
    if (kind !== 'STORE' && kind !== 'USER')
      throw new BadRequestException('Érvénytelen címzett típus.');
    return this.notificationService.listRecipientOptions(
      kind,
      search,
      listPage(page ?? '1', limit)!,
    );
  }

  @Get('my-notifications')
  async getMyNotifications(@Request() req: { user: { userId: string } }) {
    return this.notificationService.findAllByUser(req.user.userId);
  }

  @Get('my-notifications/page')
  getMyNotificationPage(
    @Request() req: { user: { userId: string } },
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notificationPage(req.user.userId, offset, limit);
  }

  @Get('store/:storeId/page')
  getStoreNotificationPage(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Request() req: { user: { userId: string } },
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notificationPage(req.user.userId, offset, limit, storeId);
  }

  private notificationPage(
    userId: string,
    offset?: string,
    limit?: string,
    storeId?: string,
  ) {
    const start = Number(offset ?? '0');
    const count = Number(limit ?? '30');
    if (
      (offset !== undefined &&
        (typeof offset !== 'string' ||
          !/^(0|[1-9][0-9]{0,9})$/.test(offset))) ||
      (limit !== undefined &&
        (typeof limit !== 'string' || !/^[1-9][0-9]{0,2}$/.test(limit))) ||
      start > 2_147_483_647 ||
      count > 100
    ) {
      throw new BadRequestException('Érvénytelen lapozási paraméter.');
    }
    return this.notificationService.findPageByUser(
      userId,
      start,
      count,
      storeId,
    );
  }

  @Patch('read-all')
  async markMyNotificationsAsRead(
    @Request() req: { user: { userId: string } },
  ) {
    return this.notificationService.markAllAsRead(req.user.userId);
  }

  @Delete('delete-all')
  async deleteAllMyNotifications(@Request() req: { user: { userId: string } }) {
    return this.notificationService.removeAllByUser(req.user.userId);
  }

  // =========================================================
  // --- 2. BOLT-SPECIFIKUS VÉGPONTOK (Van storeId) ---
  // =========================================================

  @Get('store/:storeId')
  async getStoreNotifications(
    @Param('storeId') storeId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.notificationService.findAllByUser(req.user.userId, storeId);
  }

  @Patch('store/:storeId/read-all')
  async markAllAsReadForStore(
    @Param('storeId') storeId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.notificationService.markAllAsRead(req.user.userId, storeId);
  }

  @Delete('store/:storeId/delete-all')
  async deleteAllForStore(
    @Param('storeId') storeId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.notificationService.removeAllByUser(req.user.userId, storeId);
  }

  // =========================================================
  // --- 3. EGYEDI MŰVELETEK ÉS KÜLDÉS ---
  // =========================================================

  @Delete(':id')
  async deleteNotification(
    @Param('id') id: string,
    @Request() req: { user: { userId: string } },
  ) {
    await this.notificationService.removeForUser(id, req.user.userId);
    return { success: true };
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Post('send')
  async sendAdminNotification(
    @Body() body: { store_ids: string[]; message: string },
  ) {
    return this.notificationService.sendToStores(body.store_ids, body.message);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Post('send-user')
  async sendUserNotification(
    @Body() body: { user_id: string; message: string; store_id?: string },
  ) {
    return this.notificationService.sendToUser(
      body.user_id,
      body.message,
      body.store_id,
    );
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Post('broadcast')
  async sendBroadcastNotification(
    @Body() body: { target: 'ALL' | 'OWNERS' | 'CUSTOMERS'; message: string },
  ) {
    return this.notificationService.sendBroadcast(body.target, body.message);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Post('send-users')
  async sendUsersNotification(
    @Body() body: { user_ids: string[]; message: string; store_id?: string },
  ) {
    return this.notificationService.sendToUsers(
      body.user_ids,
      body.message,
      body.store_id,
    );
  }

  // =========================================================
  // --- 4. BOLT MARKETING / VÁSÁRLÓK ELÉRÉSE VÉGPONTOK ---
  // =========================================================

  @UseGuards(StorePermissionGuard)
  @RequireStorePermission('canManageCustomers')
  @Get('store/:storeId/marketing-status')
  async getStoreMarketingStatus(
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ) {
    return this.notificationService.getStoreMarketingStatus(storeId);
  }

  @UseGuards(StorePermissionGuard)
  @RequireStorePermission('canManageCustomers')
  @Post('store/:storeId/marketing')
  async sendStoreMarketing(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() body: { message: string },
    @Request() req: { user: { userId: string; role?: string; email?: string } },
  ) {
    if (typeof body?.message !== 'string' || !body.message.trim()) {
      throw new BadRequestException('Az üzenet nem lehet üres!');
    }
    if (body.message.length > 200) {
      throw new BadRequestException(
        'Az üzenet túl hosszú! Maximum 200 karakter engedélyezett.',
      );
    }
    return this.notificationService.sendStoreMarketing(
      storeId,
      body.message.trim(),
      req.user,
    );
  }
}
