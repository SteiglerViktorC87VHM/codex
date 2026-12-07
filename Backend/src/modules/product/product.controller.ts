import { listPage } from '../../config/list-page';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Request,
  Query,
  Header,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ProductService, type ProductActor } from './product.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';

@ApiTags('product')
@ApiBearerAuth()
@Controller('product')
@UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard) // <-- Közös Guard bekötve
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Get('store/:storeId')
  @Header('Cache-Control', 'no-store')
  // A termékek listáját általában minden csapattag (pl. pénztáros) láthatja, így ide nem teszünk szigorú RequireStorePermission-t
  async getStoreProducts(@Param('storeId', ParseUUIDPipe) storeId: string) {
    return this.productService.findAllByStore(storeId);
  }

  @Get('manage/store/:storeId')
  @RequireStorePermission('canManageProducts')
  @Header('Cache-Control', 'no-store')
  async getManagedStoreProducts(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const pagination = listPage(page, limit);
    if (pagination)
      return this.productService.findManagedProductPage(storeId, pagination);
    return this.productService.findAllByStore(storeId);
  }

  @Get('store/:storeId/options')
  @RequireStorePermission('canManageProducts')
  @Header('Cache-Control', 'no-store')
  getProductOptions(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.productService.findProductOptions(
      storeId,
      listPage(page ?? '1', limit)!,
      search,
    );
  }

  @Get('store/:storeId/builder-options')
  @RequireStorePermission('canEditBuilder')
  @Header('Cache-Control', 'no-store')
  getBuilderProductOptions(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.getProductOptions(storeId, page, limit, search);
  }

  @Get('manage/store/:storeId/:id')
  @RequireStorePermission('canManageProducts')
  @Header('Cache-Control', 'no-store')
  getManagedStoreProduct(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productService.findManagedProduct(storeId, id);
  }

  @Post('store/:storeId')
  @RequireStorePermission('canManageProducts') // <-- ÚJ JOG! (És levettük a régi tulajdonos ellenőrzőt)
  async create(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() createProductDto: CreateProductDto,
    @Request() req: { user?: ProductActor; authorizedStoreId?: string },
  ) {
    return await this.productService.create(
      storeId,
      createProductDto,
      req.user,
    );
  }

  @Get()
  @Roles(Role.ADMIN, Role.STORE_OWNER) // Ez a platform szintű globális lista, itt marad a régi!
  async findAll(
    @Request() req: { user?: ProductActor },
    @Query()
    query: {
      storeId?: string;
      search?: string;
      minPrice?: number;
      maxPrice?: number;
      page?: string;
      limit?: string;
    },
  ) {
    const pagination = listPage(query.page, query.limit);
    if (pagination)
      return this.productService.findAll(req.user, query, pagination);
    return this.productService.findAll(req.user, query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return await this.productService.findOne(id);
  }

  @Patch(':id')
  @RequireStorePermission('canManageProducts') // <-- ÚJ JOG! (Frontendről küldeni kell a storeId-t a Body-ban vagy Query-ben!)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateProductDto: UpdateProductDto,
    @Request() req: { user?: ProductActor; authorizedStoreId?: string },
  ) {
    return await this.productService.update(
      id,
      updateProductDto,
      req.user,
      req.authorizedStoreId,
    );
  }

  @Delete(':id')
  @RequireStorePermission('canManageProducts') // <-- ÚJ JOG! (Frontendről küldeni kell a storeId-t a Query-ben, pl: ?storeId=...)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: ProductActor; authorizedStoreId?: string },
  ) {
    return await this.productService.remove(
      id,
      req.user,
      req.authorizedStoreId,
    );
  }
}
