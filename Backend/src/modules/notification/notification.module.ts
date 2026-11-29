import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './notification.entity';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { Store } from '../store/entities/store.entity';
import { StoreMember } from '../store-team/entities/store-member.entity';
import { User } from '../user/entities/user.entity';
import { Order } from '../order/entities/order.entity';
import { SystemSettingsModule } from '../system-settings/system-settings.module';
import { StoreTeamModule } from '../store-team/store-team.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, StoreMember, Store, User, Order]),
    SystemSettingsModule,
    forwardRef(() => StoreTeamModule),
    forwardRef(() => AuditLogModule),
  ],
  controllers: [NotificationController],
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationModule {}