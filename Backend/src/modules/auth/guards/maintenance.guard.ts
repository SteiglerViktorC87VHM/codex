import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SystemSettingsService } from '../../system-settings/system-settings.service';

@Injectable()
export class MaintenanceGuard implements CanActivate {
  constructor(private readonly systemSettingsService: SystemSettingsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const settings = await this.systemSettingsService.getSettings();

    if (!settings.maintenance_mode) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const isAdmin =
      typeof user?.role === 'string' && user.role.toUpperCase() === 'ADMIN';

    if (isAdmin) {
      return true;
    }

    throw new ServiceUnavailableException(settings.maintenance_message);
  }
}
