import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductService } from './product.service';
import { ProductController } from './product.controller';
import { Product } from './entities/product.entity';
import { StoreAccessModule } from '../store-team/store-access.module';
import { StoreModule } from 'src/modules/store/store.module';
import { CategoryModule } from '../category/category.module';
import { ProductReservation } from './entities/product-reservation.entity';
import { NotificationModule } from '../notification/notification.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Product, ProductReservation]),
    StoreModule,
    CategoryModule,
    StoreAccessModule,
    NotificationModule,
    AuditLogModule,
  ],
  controllers: [ProductController],
  providers: [ProductService],
  exports: [ProductService],
})
export class ProductModule {}
