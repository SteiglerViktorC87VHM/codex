import type { StoreActor } from '../store-team/store-access.service';
import {
  Controller,
  Post,
  Body,
  Param,
  ParseUUIDPipe,
  Request,
  UseGuards,
  HttpCode,
  Header,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ManualDeliveryService } from './manual-delivery.service';

@ApiTags('order')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('order')
export class ManualDeliveryController {
  constructor(private readonly delivery: ManualDeliveryService) {}
  @Post(':id/confirm-delivery')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
    @Body() body: unknown,
  ) {
    return this.delivery.confirm(id, req.user, body);
  }
}
