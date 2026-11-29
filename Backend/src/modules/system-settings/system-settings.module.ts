import { Global, Module, BadRequestException } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemSetting } from './entities/system-setting.entity';
import { SystemSettingsController } from './system-settings.controller';
import { SystemSettingsService } from './system-settings.service';
import { MaintenanceGuard } from '../auth/guards/maintenance.guard';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SystemSetting])],
  controllers: [SystemSettingsController],
  providers: [SystemSettingsService, MaintenanceGuard],
  exports: [SystemSettingsService, MaintenanceGuard],
})
export class SystemSettingsModule {}