import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { User } from '../user/entities/user.entity';
import { Store } from '../store/entities/store.entity';
import { AuditLogService } from './audit-log.service';
import { AuditLogController } from './audit-log.controller';
import { StoreTeamModule } from '../store-team/store-team.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuditLog, User, Store]),
    forwardRef(() => StoreTeamModule),
  ],
  controllers: [AuditLogController],
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditLogModule {}