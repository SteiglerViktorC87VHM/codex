import type { StoreActor } from '../store-team/store-access.service';
import { SaveBuilderDto } from './dto/save-builder.dto';
import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Patch,
  Param,
  Delete,
  UseInterceptors,
  UseGuards,
  Request,
  ParseUUIDPipe,
  Header,
  Headers,
} from '@nestjs/common';
import { parseBuilderRevision } from './builder-revision';
import { CatalogCacheInterceptor } from '../catalog-cache.interceptor';
import { ComponentService } from './component.service';
import { CreateComponentDto } from './dto/create-component.dto';
import { UpdateComponentDto } from './dto/update-component.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('component')
@Controller('component')
export class ComponentController {
  constructor(private readonly componentService: ComponentService) {}

  // --- NYILVÁNOS: A frontend lekéri az oldal komponenseit ---
  @UseInterceptors(CatalogCacheInterceptor)
  @Get('page/:pageId')
  findAllByPage(@Param('pageId', ParseUUIDPipe) pageId: string) {
    return this.componentService.findAllByPage(pageId);
  }

  // --- NYILVÁNOS: Egy konkrét komponens lekérése ---
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.componentService.findOne(id);
  }

  // --- VÉDETT: Tömeges szinkronizálás ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Put('page/:pageId/sync')
  syncByPage(
    @Param('pageId', ParseUUIDPipe) pageId: string,
    @Body() components: unknown,
    @Request() req: { user?: StoreActor },
  ) {
    return this.componentService.syncByPage(pageId, components, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Get('store/:storeId/builder-revision')
  @Header('Cache-Control', 'no-store')
  getBuilderRevision(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.componentService.getBuilderRevision(storeId, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Put('store/:storeId/builder')
  saveBuilder(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() payload: SaveBuilderDto,
    @Request() req: { user?: StoreActor },
    @Headers('x-builder-revision') revision?: string,
  ) {
    return revision === undefined
      ? this.componentService.saveBuilder(storeId, payload, req.user)
      : this.componentService.saveBuilder(
          storeId,
          payload,
          req.user,
          parseBuilderRevision(revision),
        );
  }

  // --- VÉDETT: Új komponens létrehozása ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Post()
  create(
    @Body() createComponentDto: CreateComponentDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.componentService.create(createComponentDto, req.user);
  }

  // --- VÉDETT: Egy komponens módosítása ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateComponentDto: UpdateComponentDto,
    @Request() req: { user?: StoreActor },
  ) {
    return this.componentService.update(id, updateComponentDto, req.user);
  }

  // --- VÉDETT: Egy komponens törlése ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.componentService.remove(id, req.user);
  }

  // --- VÉDETT: Globális listázás (Csak Admin) ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Get()
  findAll() {
    return this.componentService.findAll();
  }
}
