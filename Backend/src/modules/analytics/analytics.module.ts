import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { Order } from '../order/entities/order.entity';
import { Product } from '../product/entities/product.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { WebhookEvent } from '../webhook-event/entities/webhook-event.entity'; // ÚJ
import { StoreAccessModule } from '../store-team/store-access.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, Product, Store, User, WebhookEvent]),
    StoreAccessModule,
  ],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
})
export class AnalyticsModule {}
