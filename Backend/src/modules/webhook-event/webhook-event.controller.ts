import type { StoreActor } from '../store-team/store-access.service';
import {
  Controller,
  Header,
  Get,
  Post,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  Request,
  Query,
} from '@nestjs/common';
import { WebhookEventService } from './webhook-event.service';
import { CreateWebhookEventDto } from './dto/create-webhook-event.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../user/enum/role.enum';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { LogisticsWebhookGuard } from '../auth/guards/logistics-webhook.guard';
import { LogisticsWebhookDto } from './dto/logistics-webhook.dto';
import { PaymentWebhookGuard } from '../auth/guards/payment-webhook.guard';

@ApiTags('webhook-events')
@Controller('webhook-events')
export class WebhookEventController {
  constructor(private readonly webhookEventService: WebhookEventService) {}

  // --- 1. KAPU: közös fizetési webhook(Guarddal védve!) ---
  @Post('payment/:provider')
  @UseGuards(PaymentWebhookGuard)
  createPaymentWebhook(
    @Param('provider') provider: string, // <-- BEOLVASSA AZ URL-BŐL
    @Body() createDto: CreateWebhookEventDto,
  ) {
    // ÁTADJA A SERVICE-NEK
    return this.webhookEventService.processPaymentWebhook(provider, createDto);
  }

  // --- 2. KAPU: A LOGISZTIKÁNAK ÉS A PLUGINOKNAK ---
  @Post('logistics')
  @UseGuards(LogisticsWebhookGuard)
  createLogisticsWebhook(
    @Body() createDto: LogisticsWebhookDto,
    @Request() req: { verifiedLogisticsStoreId?: string },
  ) {
    // ÚJ: Dedikált Logisztikai metódust hívunk!
    return this.webhookEventService.processLogisticsWebhook(
      createDto,
      req.verifiedLogisticsStoreId,
    );
  }

  // --- GLOBÁLIS VÉGPONT (Szuperadmin & Tulajdonos) ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.STORE_OWNER)
  @Header('Cache-Control', 'no-store')
  @Get()
  findAll(
    @Request() req: { user?: StoreActor },
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.webhookEventService.findAll(req.user, { search, page, limit });
  }

  // --- VÉDETT: Konkrét webhook lekérése (Tulajdonos vagy Admin) ---
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.webhookEventService.findOne(id, req.user);
  }
}
