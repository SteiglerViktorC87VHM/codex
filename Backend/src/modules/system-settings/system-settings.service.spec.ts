import { BadRequestException } from '@nestjs/common';
import type { CatalogCache } from '../catalog-cache';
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

describe('Settings updates and cache invalidation', () => {
  function fixture() {
    const insert = {
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({}),
    };
    const settings = { id: 1, allow_new_stores: true };
    const repository = {
      createQueryBuilder: jest.fn().mockReturnValue(insert),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      findOne: jest.fn().mockResolvedValue(settings),
    };
    const cache = { clear: jest.fn().mockResolvedValue(undefined) };
    const catalog = { invalidateAll: jest.fn().mockResolvedValue(undefined) };
    const service = new SystemSettingsService(
      cache as unknown as Cache,
      repository as unknown as Repository<SystemSetting>,
      catalog as unknown as CatalogCache,
    );
    return { service, settings, repository, cache, catalog, insert };
  }

  it.each([
    { cart_reservation_minutes: 0 },
    { cart_reservation_minutes: 1441 },
    { cart_reservation_minutes: Number.NaN },
    { marketing_cooldown_days: -1 },
    { marketing_cooldown_days: 366 },
    { marketing_cooldown_days: Infinity },
  ])(
    'rejects invalid limits before writing any settings (%j)',
    async (patch) => {
      const { service, repository } = fixture();
      await expect(
        service.updateSettings({ ...patch, allow_new_stores: false }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.createQueryBuilder).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    },
  );

  it('keeps false toggles and normalizes fractional settings in a singleton update', async () => {
    const { service, settings, repository, insert } = fixture();
    await expect(
      service.updateSettings({
        maintenance_mode: false,
        maintenance_message: '',
        allow_new_stores: false,
        cart_reservation_minutes: 1.9,
        marketing_cooldown_days: 0,
      }),
    ).resolves.toBe(settings);
    expect(insert.values).toHaveBeenCalledWith({ id: 1 });
    expect(repository.update).toHaveBeenCalledWith(
      { id: 1 },
      {
        maintenance_mode: false,
        maintenance_message: '',
        allow_new_stores: false,
        cart_reservation_minutes: 1,
        marketing_cooldown_days: 0,
      },
    );
  });

  it('accepts the exact inclusive minimum and maximum of both time limits', async () => {
    const { service, repository } = fixture();
    const minimums = {
      cart_reservation_minutes: 1,
      marketing_cooldown_days: 0,
    };
    const maximums = {
      cart_reservation_minutes: 1440,
      marketing_cooldown_days: 365,
    };
    await service.updateSettings(minimums);
    await service.updateSettings(maximums);
    expect(repository.update.mock.calls).toEqual([
      [{ id: 1 }, minimums],
      [{ id: 1 }, maximums],
    ]);
  });

  it('provides an actionable, field-specific message for rejected values', async () => {
    const { service } = fixture();
    await expect(
      service.updateSettings({ cart_reservation_minutes: 0 }),
    ).rejects.toThrow('A kosárfoglalási idő 1 és 1440 perc között lehet!');
    await expect(
      service.updateSettings({ marketing_cooldown_days: -1 }),
    ).rejects.toThrow('A marketing cooldown 0 és 365 nap között lehet!');
  });

  it('leaves stored settings intact when there is no update', async () => {
    const { service, settings, repository } = fixture();
    await expect(service.updateSettings({})).resolves.toBe(settings);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('clears both the general and the tenant catalog cache', async () => {
    const { service, cache, catalog } = fixture();
    await expect(service.clearCache()).resolves.toMatchObject({
      success: true,
    });
    expect(cache.clear).toHaveBeenCalledTimes(1);
    expect(catalog.invalidateAll).toHaveBeenCalledTimes(1);
  });

  it('surfaces a catalog invalidation failure to the caller', async () => {
    const { service, catalog } = fixture();
    catalog.invalidateAll.mockRejectedValueOnce(
      new Error('synthetic cache failure'),
    );
    await expect(service.clearCache()).rejects.toThrow(
      'synthetic cache failure',
    );
  });
});
