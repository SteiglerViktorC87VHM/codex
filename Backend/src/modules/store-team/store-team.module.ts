import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StoreRole } from './entities/store-role.entity';
import { StoreMember } from './entities/store-member.entity';
import { User } from '../user/entities/user.entity';
import { Store } from '../store/entities/store.entity';
import { StoreTeamService } from './store-team.service';
import { StoreTeamController } from './store-team.controller';
import { NotificationModule } from '../notification/notification.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { StoreAccessModule } from './store-access.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([StoreRole, StoreMember, User, Store]),
    StoreAccessModule,
    NotificationModule,
    AuditLogModule,
  ],
  controllers: [StoreTeamController],
  providers: [StoreTeamService],
})
export class StoreTeamModule {}
