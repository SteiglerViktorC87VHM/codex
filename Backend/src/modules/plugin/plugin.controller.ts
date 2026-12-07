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
  Header,
  BadRequestException,
} from '@nestjs/common';
import { PluginService, type PluginActor } from './plugin.service';
import { CreatePluginDto } from './dto/create-plugin.dto';
import { UpdatePluginDto } from './dto/update-plugin.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';

@Controller('plugins')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PluginController {
  constructor(private readonly pluginService: PluginService) {}

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() dto: CreatePluginDto, @Request() req: { user: PluginActor }) {
    return this.pluginService.create(dto, req.user);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  findAllActive(@Request() req: { user: PluginActor }) {
    return this.pluginService.findAllActive(req.user);
  }

  @Get('all')
  @Roles(Role.ADMIN)
  @Header('Cache-Control', 'no-store')
  findAllForAdmin(
    @Query('search') search: string | undefined,
    @Query('isArchived') isArchived: string | undefined,
    @Request() req: { user: PluginActor },
  ) {
    if (
      isArchived !== undefined &&
      isArchived !== 'true' &&
      isArchived !== 'false'
    ) {
      throw new BadRequestException('Érvénytelen archiválási szűrő.');
    }
    return this.pluginService.findAllForAdmin(
      search,
      isArchived === 'true',
      req.user,
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user: PluginActor },
  ) {
    return this.pluginService.findOne(id, req.user);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePluginDto,
    @Request() req: { user: PluginActor },
  ) {
    return this.pluginService.update(id, dto, req.user);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user: PluginActor },
  ) {
    return this.pluginService.remove(id, req.user);
  }

  @Patch(':id/toggle-active')
  @Roles(Role.ADMIN)
  toggleActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('is_active') isActive: boolean,
    @Request() req: { user: PluginActor },
  ) {
    return this.pluginService.toggleActive(id, isActive, req.user);
  }

  @Patch(':id/toggle-archive')
  @Roles(Role.ADMIN)
  toggleArchive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('is_archived') isArchived: boolean,
    @Request() req: { user: PluginActor },
  ) {
    return this.pluginService.toggleArchive(id, isArchived, req.user);
  }
}
