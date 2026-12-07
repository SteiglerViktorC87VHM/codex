import { getRepositoryToken } from '@nestjs/typeorm';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { Store } from './entities/store.entity';
import { StoreConfig } from './entities/store-config';
import { Test, TestingModule } from '@nestjs/testing';
import { StoreService } from './store.service';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

describe('StoreService', () => {
  let service: StoreService;
  const settings = { getSettings: jest.fn() };
  const stores = { findOne: jest.fn(), create: jest.fn(), save: jest.fn() };
  const owner = { userId: 'owner', role: 'store_owner' };

  beforeEach(async () => {
    jest.resetAllMocks();
    settings.getSettings.mockResolvedValue({ allow_new_stores: true });
    stores.findOne.mockResolvedValue(null);
    stores.create.mockImplementation((data) => ({ ...data }));
    stores.save.mockImplementation(async (store) => store);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StoreService,
        { provide: SystemSettingsService, useValue: settings },
        { provide: getRepositoryToken(Store), useValue: stores },
        { provide: getRepositoryToken(StoreConfig), useValue: {} },
      ],
    }).compile();

    service = module.get<StoreService>(StoreService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('enforces the store creation switch while allowing the existing platform admin exception', async () => {
    settings.getSettings.mockResolvedValue({ allow_new_stores: false });
    await expect(
      service.create({ name: 'Árvíz Bolt' }, owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(stores.save).not.toHaveBeenCalled();
    await expect(
      service.create(
        { name: 'Árvíz Bolt' },
        { userId: 'admin', roles: ['ADMIN'] },
      ),
    ).resolves.toMatchObject({
      slug: 'arviz-bolt',
      owner: { id: 'admin' },
      config: { bannerText: 'Üdvözöljük a Árvíz Bolt boltban!' },
    });
  });

  it.each(['UQ_790b2968701a6ff5ff383237765', 'UQ_a205ca5a37fa5e10005f003aaf3'])(
    'reports a PostgreSQL uniqueness collision as a conflict (%s)',
    async (constraint) => {
      stores.save.mockRejectedValue(
        new QueryFailedError(
          'INSERT',
          [],
          Object.assign(new Error(), { code: '23505', constraint }),
        ),
      );
      await expect(
        service.create({ name: 'Existing name', slug: 'new-url' }, owner),
      ).rejects.toBeInstanceOf(ConflictException);
    },
  );

  it('preserves unrelated database failures for the normal error handler', async () => {
    const failure = new QueryFailedError(
      'INSERT',
      [],
      Object.assign(new Error(), { code: '23503' }),
    );
    stores.save.mockRejectedValue(failure);
    await expect(service.create({ name: 'Fixture store' }, owner)).rejects.toBe(
      failure,
    );
  });
});
