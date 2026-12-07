import { Module } from '@nestjs/common';
import { StripeConnectAttempt } from '../payment/entities/stripe-connect-attempt.entity';
import { InstalledPluginService } from './installed-plugin.service';
import { InstalledPluginController } from './installed-plugin.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InstalledPlugin } from './entities/installed-plugin.entity';
import { Store } from '../store/entities/store.entity';
import { Plugin } from '../plugin/entities/plugin.entity';
import { StoreAccessModule } from '../store-team/store-access.module';
import { StoreModule } from '../store/store.module';
import { NotificationModule } from '../notification/notification.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      InstalledPlugin,
      Store,
      Plugin,
      StripeConnectAttempt,
    ]),
    StoreModule,
    StoreAccessModule,
    NotificationModule,
    AuditLogModule,
  ],
  controllers: [InstalledPluginController],
  providers: [InstalledPluginService],
  exports: [InstalledPluginService],
})
export class InstalledPluginModule {}
