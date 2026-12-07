import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseInterceptors,
  UseGuards,
  Request,
  Query,
  ParseUUIDPipe,
  Headers,
} from '@nestjs/common';
import { parseBuilderRevision } from '../component/builder-revision';
import { CatalogCacheInterceptor } from '../catalog-cache.interceptor';
import { PageService } from './page.service';
import { CreatePageDto } from './dto/create-page.dto';
import { UpdatePageDto } from './dto/update-page.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('page')
@Controller('page')
export class PageController {
  constructor(private readonly pageService: PageService) {}

  // --- NYILVÁNOS VÉGPONTOK (A webshop frontend számára) ---

  @UseInterceptors(CatalogCacheInterceptor)
  @Get('store/:storeId')
  findAllByStore(@Param('storeId', ParseUUIDPipe) storeId: string) {
    return this.pageService.findAllByStore(storeId);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.pageService.findOne(id);
  }

  // --- SZIGORÚAN VÉDETT VÉGPONTOK (Bolt Tulajdonos vagy Admin) ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Post()
  create(
    @Body() createPageDto: CreatePageDto,
    @Request() req,
    @Headers('x-builder-revision') revision?: string,
  ) {
    return revision === undefined
      ? this.pageService.create(createPageDto, req.user)
      : this.pageService.create(
          createPageDto,
          req.user,
          parseBuilderRevision(revision),
        );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updatePageDto: UpdatePageDto,
    @Request() req,
  ) {
    return this.pageService.update(id, updatePageDto, req.user); // Átadjuk a usert
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.STORE_OWNER, Role.ADMIN)
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req,
    @Headers('x-builder-revision') revision?: string,
  ) {
    return revision === undefined
      ? this.pageService.remove(id, req.user)
      : this.pageService.remove(id, req.user, parseBuilderRevision(revision));
  }

  // --- GLOBÁLIS VÉGPONT (Kizárólag Szuperadmin) ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.STORE_OWNER) // Beengedjük a tulajdonosokat is
  @Get()
  findAll(
    @Request() req,
    @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string,
    @Query('search') search?: string,
  ) {
    // Átadjuk a currentUser-t és a szűrőket a Service-nek
    return this.pageService.findAll(req.user, { storeId, search });
  }
}
