import type { Cache } from 'cache-manager';
import type { EntityManager, Repository } from 'typeorm';
import { SystemSettingsService } from './system-settings.service';
import { SystemSetting } from './entities/system-setting.entity';

describe('Reservation settings use the caller transaction', () => {
  const value = { id: 1, cart_reservation_minutes: 20 };
  it.each([true, false])(
    'does not borrow a second connection (existing=%s)',
    async (exists) => {
      const globalRepository = {
        findOne: jest.fn().mockRejectedValue(new Error('pool exhausted')),
      };
      const builder = {
        insert: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        orIgnore: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({}),
      };
      const transactional = {
        findOne: jest.fn().mockResolvedValue(exists ? value : null),
        createQueryBuilder: jest.fn().mockReturnValue(builder),
        findOneByOrFail: jest.fn().mockResolvedValue(value),
      };
      const manager = {
        getRepository: jest.fn().mockReturnValue(transactional),
      };
      const service = new SystemSettingsService(
        {} as Cache,
        globalRepository as unknown as Repository<SystemSetting>,
      );
      await expect(
        service.getSettings(manager as unknown as EntityManager),
      ).resolves.toEqual(value);
      expect(manager.getRepository).toHaveBeenCalledWith(SystemSetting);
      expect(globalRepository.findOne).not.toHaveBeenCalled();
      expect(builder.execute).toHaveBeenCalledTimes(exists ? 0 : 1);
      expect(transactional.findOneByOrFail).toHaveBeenCalledTimes(
        exists ? 0 : 1,
      );
    },
  );

  it('keeps standalone reads on the injected repository', async () => {
    const repository = { findOne: jest.fn().mockResolvedValue(value) };
    const service = new SystemSettingsService(
      {} as Cache,
      repository as unknown as Repository<SystemSetting>,
    );
    expect(await service.getSettings()).toBe(value);
  });
});
