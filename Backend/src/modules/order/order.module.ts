// Backend/src/modules/order/order.module.ts
import { Module } from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Order } from './entities/order.entity';
import { CheckoutAttempt } from './entities/checkout-attempt.entity';
import { OrderItem } from './entities/order-item.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { MailModule } from '../mail/mail.module';
import { InstalledPluginModule } from '../installed-plugin/installed-plugin.module';
import { ProductModule } from '../product/product.module';
import { Product } from '../product/entities/product.entity';
import { ProductReservation } from '../product/entities/product-reservation.entity';
import { StoreAccessModule } from '../store-team/store-access.module';
import { NotificationModule } from '../notification/notification.module';
import { CouponModule } from '../coupon/coupon.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CheckoutAttempt,
      Order,
      OrderItem,
      Store,
      User,
      Product,
      ProductReservation,
    ]),
    MailModule,
    InstalledPluginModule,
    ProductModule,
    StoreAccessModule,
    NotificationModule,
    CouponModule,
    AuditLogModule,
  ],
  controllers: [OrderController],
  providers: [OrderService],
  exports: [OrderService],
})
export class OrderModule {}
