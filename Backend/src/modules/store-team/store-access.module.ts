import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Store } from '../store/entities/store.entity';
import { StoreMember } from './entities/store-member.entity';
import { StoreAccessService } from './store-access.service';

@Module({
  imports: [TypeOrmModule.forFeature([Store, StoreMember])],
  providers: [StoreAccessService],
  exports: [StoreAccessService],
})
export class StoreAccessModule {}
