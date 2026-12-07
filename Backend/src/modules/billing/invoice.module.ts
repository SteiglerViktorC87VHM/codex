import { ManualDeliveryService } from './manual-delivery.service';
import { ManualDeliveryController } from './manual-delivery.controller';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Order } from '../order/entities/order.entity';
import { InvoiceService } from './invoice.service';
import { InvoiceFactory } from './invoice.factory';
import { InstalledPluginModule } from '../installed-plugin/installed-plugin.module';
import { InvoiceRecoveryService } from './invoice-recovery.service';
import { InvoiceRecoveryController } from './invoice-recovery.controller';
import { StoreAccessModule } from '../store-team/store-access.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [
    InstalledPluginModule,
    NotificationModule,
    StoreAccessModule,
    AuditLogModule,
    TypeOrmModule.forFeature([Order]),
  ],
  controllers: [InvoiceRecoveryController, ManualDeliveryController],
  providers: [
    InvoiceService,
    InvoiceFactory,
    InvoiceRecoveryService,
    ManualDeliveryService,
  ],
  exports: [InvoiceService],
})
export class InvoiceModule {}
