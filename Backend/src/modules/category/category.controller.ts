import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { RequireStorePermission } from '../auth/decorators/require-store-permission.decorator';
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
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { CategoryService, type CategoryActor } from './category.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('categories')
@Controller('categories')
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  @Get('store/:storeId')
  findAllByStore(@Param('storeId', ParseUUIDPipe) storeId: string) {
    return this.categoryService.findAllByStore(storeId);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.categoryService.findOne(id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.STORE_OWNER) // Beengedjük a tulajdonosokat is
  @Get()
  findAllGlobal(
    @Request() req: { user: CategoryActor },
    @Query('storeId') storeId?: string,
    @Query('search') search?: string,
  ) {
    return this.categoryService.findAllGlobal(req.user, { storeId, search });
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard, StorePermissionGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @RequireStorePermission('canManageProducts')
  @Post()
  create(@Body() createCategoryDto: CreateCategoryDto) {
    return this.categoryService.create(createCategoryDto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateCategoryDto: UpdateCategoryDto,
    @Request() req: { user: CategoryActor },
  ) {
    return this.categoryService.update(id, updateCategoryDto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user: CategoryActor },
  ) {
    return this.categoryService.remove(id, req.user);
  }
}
