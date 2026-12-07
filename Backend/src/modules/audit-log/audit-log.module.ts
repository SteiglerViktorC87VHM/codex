import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { User } from '../user/entities/user.entity';
import { Store } from '../store/entities/store.entity';
import { AuditLogService } from './audit-log.service';
import { AuditLogController } from './audit-log.controller';
import { StoreAccessModule } from '../store-team/store-access.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuditLog, User, Store]),
    StoreAccessModule,
  ],
  controllers: [AuditLogController],
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditLogModule {}
