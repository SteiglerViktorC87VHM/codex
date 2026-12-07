import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './notification.entity';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { StoreAccessModule } from '../store-team/store-access.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, Store, User]),
    SystemSettingsModule,
    StoreAccessModule,
    AuditLogModule,
  ],
  controllers: [NotificationController],
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationModule {}
