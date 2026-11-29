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
import { StoreTeamModule } from '../store-team/store-team.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [InstalledPluginModule, NotificationModule, StoreTeamModule, AuditLogModule, TypeOrmModule.forFeature([Order])],
  controllers: [InvoiceRecoveryController, ManualDeliveryController],
  providers: [InvoiceService, InvoiceFactory, InvoiceRecoveryService, ManualDeliveryService],
  exports: [InvoiceService], 
})
export class InvoiceModule {}