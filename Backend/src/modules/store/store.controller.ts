import { listPage } from '../../config/list-page';
import { MailService } from '../mail/mail.service';
import { AuthRateLimitGuard } from '../auth/guards/auth-rate-limit.guard';
import { ContactStoreDto } from './dto/contact-store.dto';
import {
  Controller,
  ServiceUnavailableException,
  Get,
  Post,
  Body,
  Request,
  UseGuards,
  Patch,
  Param,
  Delete,
  ParseUUIDPipe,
  Query,
  Header,
  HttpCode,
} from '@nestjs/common';
import { StoreService, type StoreRequestActor } from './store.service';
import { CreateStoreDto } from './dto/create-store.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { UpdateStoreDto } from './dto/update-store.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';
import { CatalogCardsDto } from './dto/catalog-cards.dto';

@ApiTags('store')
@ApiBearerAuth()
@Controller('store')
export class StoreController {
  constructor(
    private readonly storeService: StoreService,
    private readonly mail: MailService,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('my-stores')
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  findAllMyStores(@Request() req: { user: StoreRequestActor }) {
    return this.storeService.findAllByUser(req.user.userId);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('includeProducts') includeProducts?: string,
    @Query('productId', new ParseUUIDPipe({ optional: true }))
    productId?: string,
  ) {
    return this.storeService.findPublic(
      { id },
      includeProducts !== 'false',
      productId,
    );
  }

  // PUBLIKUS VÉGPONT: Bárki lekérheti a boltot a link alapján
  @Get('by-slug/:slug')
  @Header('Cache-Control', 'no-store')
  findOneBySlug(
    @Param('slug') slug: string,
    @Query('includeProducts') includeProducts?: string,
    @Query('productId', new ParseUUIDPipe({ optional: true }))
    productId?: string,
  ) {
    return this.storeService.findPublic(
      { slug },
      includeProducts !== 'false',
      productId,
    );
  }

  @Get(':storeId/category/:categoryId/products')
  @Header('Cache-Control', 'no-store')
  findCategoryProducts(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.storeService.findCategoryProducts(
      storeId,
      categoryId,
      listPage(page ?? '1', limit)!,
    );
  }

  @Post(':storeId/contact')
  @UseGuards(AuthRateLimitGuard)
  async sendContact(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() input: ContactStoreDto,
  ) {
    const { email, storeName } =
      await this.storeService.contactDestination(storeId);
    try {
      await this.mail.sendStoreContact(email, storeName, {
        name: input.name.trim(),
        email: input.email,
        message: input.message.trim(),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Az üzenet most nem kézbesíthető. Próbáld újra később.',
      );
    }
    return { sent: true };
  }

  @Post(':id/catalog-cards')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  findCatalogCards(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { ids }: CatalogCardsDto,
    @Query('includeCategory') includeCategory?: string,
  ) {
    return this.storeService.findCatalogCards(
      id,
      ids,
      includeCategory === 'true',
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Post()
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  create(
    @Body() createStoreDto: CreateStoreDto,
    @Request() req: { user: StoreRequestActor },
  ) {
    return this.storeService.create(createStoreDto, req.user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get()
  @Roles(Role.ADMIN, Role.STORE_OWNER)
  findAll(
    @Request() req: { user: StoreRequestActor },
    @Query('storeId') storeId?: string,
    @Query('ownerId') ownerId?: string,
    @Query('search') search?: string,
  ) {
    // Átadjuk a Service-nek
    return this.storeService.findAll(req.user, { storeId, ownerId, search });
  }

  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @Patch(':storeId') // <--- :id lecserélve :storeId-ra
  @RequireStorePermission('canManageStore')
  async update(
    @Param('storeId', ParseUUIDPipe) storeId: string, // <--- id lecserélve storeId-ra
    @Body() updateStoreDto: UpdateStoreDto,
    @Request() req: { user: StoreRequestActor },
  ) {
    return await this.storeService.update(storeId, updateStoreDto, req.user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Delete(':id')
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user: StoreRequestActor },
  ) {
    return await this.storeService.remove(id, req.user);
  }
}
