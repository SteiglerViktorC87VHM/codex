import type { StoreActor } from '../store-team/store-access.service';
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
  Header,
} from '@nestjs/common';
import { InstalledPluginService } from './installed-plugin.service';
import { CreateInstalledPluginDto } from './dto/create-installed-plugin.dto';
import { UpdateInstalledPluginDto } from './dto/update-installed-plugin.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('installed-plugins')
@ApiBearerAuth()
@Controller('installed-plugins')
@UseGuards(JwtAuthGuard, RolesGuard)
export class InstalledPluginController {
  constructor(
    private readonly installedPluginService: InstalledPluginService,
  ) {}

  // A validált store_id az irányadó, nem egy külön query/body storeId.
  // A service ellenőrzi a canManagePlugins jogot a tényleges bolthoz.
  @Post()
  @Header('Cache-Control', 'no-store')
  create(
    @Body() createDto: CreateInstalledPluginDto,
    @Request() req: { user: StoreActor & { email?: string } },
  ) {
    return this.installedPluginService.create(createDto, req.user);
  }

  @Roles(Role.ADMIN)
  @Get()
  @Header('Cache-Control', 'no-store')
  findAll(@Request() req: { user: StoreActor & { email?: string } }) {
    return this.installedPluginService.findAll(req.user);
  }

  @Get('store/:storeId')
  @Header('Cache-Control', 'no-store')
  findAllByStore(
    @Param('storeId', new ParseUUIDPipe()) storeId: string,
    @Request() req: { user: StoreActor & { email?: string } },
  ) {
    return this.installedPluginService.findAllByStoreForActor(
      storeId,
      req.user,
    );
  }

  // A telepítés saját store_id mezője alapján történik a jogosultságvizsgálat.
  // A régi frontend ?storeId= paramétere elfogadható, de nem hiteles kontextus.
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Request() req: { user: StoreActor & { email?: string } },
  ) {
    return this.installedPluginService.findOne(id, req.user);
  }

  @Post(':id/check-shipping')
  @Header('Cache-Control', 'no-store')
  checkShipping(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Request() req: { user: StoreActor },
  ) {
    return this.installedPluginService.checkShipping(id, req.user);
  }

  @Post(':id/orders/:orderId/tracking')
  @Header('Cache-Control', 'no-store')
  registerShipment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() body: unknown,
    @Request() req: { user: StoreActor },
  ) {
    return this.installedPluginService.registerShipment(
      id,
      orderId,
      body,
      req.user,
    );
  }

  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() updateDto: UpdateInstalledPluginDto,
    @Request() req: { user: StoreActor & { email?: string } },
  ) {
    return this.installedPluginService.update(id, updateDto, req.user);
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Request() req: { user: StoreActor & { email?: string } },
  ) {
    return this.installedPluginService.remove(id, req.user);
  }
}
