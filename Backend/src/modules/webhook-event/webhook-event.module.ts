import { LogisticsWebhookGuard } from '../auth/guards/logistics-webhook.guard';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebhookEventService } from './webhook-event.service';
import { WebhookEventController } from './webhook-event.controller';
import { WebhookEvent } from './entities/webhook-event.entity';
import { Order } from 'src/modules/order/entities/order.entity';
import { Plugin } from 'src/modules/plugin/entities/plugin.entity';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { InvoiceModule } from '../billing/invoice.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      WebhookEvent,
      Order,
      Plugin,
      Product,
      ProductReservation,
    ]),
    InvoiceModule,
    NotificationModule,
  ],
  controllers: [WebhookEventController],
  providers: [WebhookEventService, LogisticsWebhookGuard],
  exports: [WebhookEventService],
})
export class WebhookEventModule {}
