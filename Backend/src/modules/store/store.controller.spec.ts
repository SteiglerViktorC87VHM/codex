import { MailService } from '../mail/mail.service';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';
import { Store } from './entities/store.entity';
import { StoreConfig } from './entities/store-config';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';

describe('StoreController', () => {
  const id = '0170162a-56e0-4664-aedc-e752337b96df';
  const store = {
    id,
    slug: 'local-shop',
    name: 'Local shop',
    stripe_account_id: 'internal-account',
    owner: {
      id: 'owner',
      password: 'synthetic-hash',
      email: 'owner@example.test',
    },
    config: {
      primaryColor: '#0044cc',
      store: { owner: { password: 'synthetic-hash' } },
    },
    products: [
      {
        id: 'product',
        name: 'Product',
        store: { stripe_account_id: 'internal-account' },
      },
    ],
  };
  const findOne = jest.fn();
  let controller: StoreController;

  beforeEach(async () => {
    findOne.mockReset().mockResolvedValue(store);
    const module = await Test.createTestingModule({
      controllers: [StoreController],
      providers: [
        { provide: MailService, useValue: { sendStoreContact: jest.fn() } },
        StoreService,
        { provide: getRepositoryToken(Store), useValue: { findOne } },
        { provide: getRepositoryToken(StoreConfig), useValue: {} },
        { provide: SystemSettingsService, useValue: {} },
      ],
    })
      .overrideGuard(StorePermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(StoreController);
  });

  it.each(['id', 'slug'] as const)(
    'projects only the public fields when looking up by %s',
    async (key) => {
      const value = store[key];
      const result =
        key === 'id'
          ? await controller.findOne(value)
          : await controller.findOneBySlug(value);
      expect(findOne).toHaveBeenCalledWith({
        where: { [key]: value },
        relations: { config: true, products: true },
      });
      expect(JSON.parse(JSON.stringify(result))).toEqual({
        id,
        slug: store.slug,
        name: store.name,
        config: { primaryColor: '#0044cc' },
        products: [{ id: 'product', name: 'Product' }],
      });
    },
  );
});
