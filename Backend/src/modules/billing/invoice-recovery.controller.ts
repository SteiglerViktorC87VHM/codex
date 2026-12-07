import type { StoreActor } from '../store-team/store-access.service';
import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Request,
  UseGuards,
  Header,
  HttpCode,
  Body,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { InvoiceRecoveryService } from './invoice-recovery.service';

@ApiTags('order')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('order')
export class InvoiceRecoveryController {
  constructor(private readonly recovery: InvoiceRecoveryService) {}

  @Header('Cache-Control', 'no-store')
  @Get(':id/invoice-status')
  getStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.recovery.getStatus(id, req.user);
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post(':id/retry-invoice')
  retry(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.recovery.retry(id, req.user);
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post(':id/reconcile-invoice')
  reconcile(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
    @Body('documentId') documentId?: unknown,
  ) {
    return this.recovery.reconcile(id, req.user, documentId);
  }

  @Header('Cache-Control', 'no-store')
  @Get(':id/invoice-billing-details')
  getBillingDetails(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
  ) {
    return this.recovery.getBillingDetails(id, req.user);
  }

  @Header('Cache-Control', 'no-store')
  @Patch(':id/invoice-billing-details')
  correctBillingDetails(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: { user?: StoreActor },
    @Body() body: unknown,
  ) {
    return this.recovery.correctBillingDetails(id, req.user, body);
  }
}
