import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { MaintenanceGuard } from './maintenance.guard';
import { SystemSettingsService } from '../../system-settings/system-settings.service';

describe('MaintenanceGuard', () => {
  const settings = { getSettings: jest.fn() };
  let guard: MaintenanceGuard;
  const context = (user?: unknown) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;
  beforeEach(() => {
    jest.resetAllMocks();
    guard = new MaintenanceGuard(settings as unknown as SystemSettingsService);
    settings.getSettings.mockResolvedValue({
      maintenance_mode: true,
      maintenance_message: 'Karbantartás',
    });
  });
  it('UT-MNT-01: allows requests when maintenance is disabled', async () => {
    settings.getSettings.mockResolvedValue({ maintenance_mode: false });
    await expect(guard.canActivate(context())).resolves.toBe(true);
  });
  it('UT-MNT-02: rejects anonymous requests during maintenance', async () => {
    await expect(guard.canActivate(context())).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
  it('UT-MNT-03: rejects ordinary users during maintenance', async () => {
    await expect(guard.canActivate(context({ role: 'user' }))).rejects.toThrow(
      'Karbantartás',
    );
  });
  it('UT-MNT-04: allows administrators during maintenance', async () => {
    await expect(guard.canActivate(context({ role: 'admin' }))).resolves.toBe(
      true,
    );
  });
});
