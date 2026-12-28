import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CacheModule, CACHE_MANAGER } from '@nestjs/cache-manager';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import request = require('supertest');
import { ProductController } from './product.controller';
import { ProductService } from './product.service';
import { Product } from './entities/product.entity';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { createJwtOptions } from '../auth/jwt.config';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { StoreAccessService } from '../store-team/store-access.service';
import { StoreRole } from '../store-team/entities/store-role.entity';
import { StoreMember } from '../store-team/entities/store-member.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { Role } from '../user/enum/role.enum';
import { StoreService } from '../store/store.service';
import { CategoryService } from '../category/category.service';
import { NotificationService } from '../notification/notification.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { AuditLogService } from '../audit-log/audit-log.service';

// Real controller, guards, strategy and services; only persistence/external effects are mocked.
describe('Product tenant isolation over HTTP (mock persistence)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const storeA = 'a11a0000-0000-4000-8000-000000000001',
    storeB = 'a11a0000-0000-4000-8000-000000000002';
  const ownerA = 'owner-a',
    ownerB = 'owner-b';
  const productA = 'a11a0000-0000-4000-8000-000000000003';
  const productB = 'a11a0000-0000-4000-8000-000000000004';
  const missingProduct = 'a11a0000-0000-4000-8000-000000000005';
  const member = 'member-a',
    denied = 'denied-a',
    admin = 'admin';
  const cfg = {
    get: (key: string) =>
      key === 'JWT_SECRET'
        ? 'isolated-product-test-key-not-production'
        : undefined,
  } as unknown as ConfigService;
  const stores = { findOne: jest.fn() };
  const members = { findOne: jest.fn() };
  const products = {
    findOne: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    count: jest.fn(),
  };
  const txManager = {
    findOne: jest.fn(),
    save: products.save,
    remove: products.remove,
    query: jest.fn(),
    transaction: jest.fn(),
  };
  Object.assign(products, { manager: txManager });
  const categories = { create: jest.fn(), remove: jest.fn() };
  const cache = { del: jest.fn() };
  const audit = { record: jest.fn() };
  const rows = new Map<string, any>();
  const bearer = (id = ownerA, role = Role.STORE_OWNER) =>
    `Bearer ${jwt.sign({ sub: id, role, email: 'test@example.invalid' })}`;
  const patch = (
    id: string,
    store: string | undefined,
    auth = bearer(),
    body: object = { price: 3000 },
  ) =>
    request(app.getHttpServer())
      .patch(`/product/${id}${store ? `?storeId=${store}` : ''}`)
      .set('Authorization', auth)
      .send(body);
  const remove = (id: string, store: string | undefined, auth = bearer()) =>
    request(app.getHttpServer())
      .delete(`/product/${id}${store ? `?storeId=${store}` : ''}`)
      .set('Authorization', auth);
  const noMutation = () => {
    expect(products.save).not.toHaveBeenCalled();
    expect(products.remove).not.toHaveBeenCalled();
    expect(categories.create).not.toHaveBeenCalled();
    expect(categories.remove).not.toHaveBeenCalled();
    expect(cache.del).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register(createJwtOptions(cfg)),
        CacheModule.register(),
      ],
      controllers: [ProductController],
      providers: [
        JwtStrategy,
        JwtAuthGuard,
        RolesGuard,
        StorePermissionGuard,
        // Explicit construction avoids undefined design:paramtypes caused by
        // circular module imports. The service methods themselves remain real.
        {
          provide: StoreAccessService,
          useFactory: () =>
            new StoreAccessService(stores as any, members as any),
        },
        {
          provide: ProductService,
          useFactory: () =>
            new ProductService(
              cache as any,
              products as any,
              {} as any,
              categories as any,
              {} as any,
              {} as any,
              audit as any,
            ),
        },
        { provide: ConfigService, useValue: cfg },
        { provide: CACHE_MANAGER, useValue: cache },
        { provide: getRepositoryToken(Product), useValue: products },
        { provide: getRepositoryToken(Store), useValue: stores },
        { provide: getRepositoryToken(StoreMember), useValue: members },
        { provide: getRepositoryToken(StoreRole), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: StoreService, useValue: {} },
        { provide: CategoryService, useValue: categories },
        { provide: NotificationService, useValue: {} },
        { provide: SystemSettingsService, useValue: {} },
        { provide: AuditLogService, useValue: audit },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = module.get(JwtService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    rows.clear();
    rows.set(productA, {
      id: productA,
      name: 'Product A',
      price: 1000,
      stock: 10,
      storeId: storeA,
      store: { id: storeA, owner: { id: ownerA } },
      category: { id: 'cat-a', name: 'Category A' },
      images: [],
    });
    rows.set(productB, {
      id: productB,
      name: 'Product B',
      price: 2000,
      stock: 10,
      storeId: storeB,
      store: { id: storeB, owner: { id: ownerB } },
      category: { id: 'cat-b', name: 'Category B' },
      images: [],
    });
    stores.findOne.mockImplementation(async ({ where }) => {
      if (where.id === storeA) return { id: storeA, owner: { id: ownerA } };
      if (where.id === storeB) return { id: storeB, owner: { id: ownerB } };
      return null;
    });
    members.findOne.mockImplementation(async ({ where }) => {
      if (where.store.id !== storeA) return null;
      if (where.user.id === member)
        return { role: { canManageProducts: true } };
      if (where.user.id === denied)
        return { role: { canManageProducts: false } };
      return null;
    });
    products.findOne.mockImplementation(
      async ({ where }) => rows.get(where.id) ?? null,
    );
    txManager.transaction.mockImplementation((fn) => fn(txManager));
    txManager.findOne.mockImplementation((_entity, options) =>
      products.findOne(options),
    );
    txManager.query.mockImplementation(async (sql, params) => {
      if (sql.includes('SUM('))
        return [{ reserved: '0', holds: '0', min_quantity: '1' }];
      if (
        sql.includes('FROM store_role') &&
        params[0] === storeA &&
        params[1] === member
      )
        return [{ id: 'editor-role' }];
      if (
        sql.includes('FROM store_member') &&
        params[0] === 'editor-role' &&
        params[1] === storeA &&
        params[2] === member
      )
        return [{ id: 'editor-membership' }];
      return [];
    });
    products.save.mockImplementation(async (p) => p);
    products.remove.mockImplementation(async (p) => {
      rows.delete(p.id);
      return p;
    });
    // Keep category cleanup out of this specific isolation test: another product remains.
    products.count.mockResolvedValue(1);
    cache.del.mockResolvedValue(undefined);
    audit.record.mockResolvedValue(undefined);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('TEN-01: owner cannot update a foreign product with an authorized storeId', async () => {
    await patch(productB, storeA).expect(403);
    noMutation();
    expect(rows.get(productB).price).toBe(2000);
  });
  it('TEN-02: owner cannot delete a foreign product with an authorized storeId', async () => {
    await remove(productB, storeA).expect(403);
    noMutation();
    expect(rows.has(productB)).toBe(true);
  });
  it('TEN-03: owner can update own product', async () => {
    await patch(productA, storeA).expect(200);
    expect(rows.get(productA).price).toBe(3000);
    expect(products.save).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId: storeA,
        action: 'PRODUCT_UPDATED',
        entityId: productA,
      }),
      txManager,
    );
    expect(cache.del).toHaveBeenCalledWith(`/product/store/${storeA}`);
  });
  it('TEN-04: owner can delete own product', async () => {
    await remove(productA, storeA).expect(200);
    expect(products.remove).toHaveBeenCalledTimes(1);
    expect(rows.has(productA)).toBe(false);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId: storeA,
        action: 'PRODUCT_DELETED',
        entityId: productA,
      }),
    );
  });
  it('TEN-05: permitted member can update own store product', async () => {
    await patch(productA, storeA, bearer(member, Role.USER)).expect(200);
    expect(products.save).toHaveBeenCalledTimes(1);
  });
  it('TEN-06: permitted member can delete own store product when category remains nonempty', async () => {
    await remove(productA, storeA, bearer(member, Role.USER)).expect(200);
    expect(products.remove).toHaveBeenCalledTimes(1);
  });
  it('TEN-07: member lacking permission cannot update product', async () => {
    await patch(productA, storeA, bearer(denied, Role.USER)).expect(403);
    noMutation();
  });
  it('TEN-08: platform admin can update without a storeId', async () => {
    await patch(productB, undefined, bearer(admin, Role.ADMIN)).expect(200);
    expect(products.save).toHaveBeenCalledTimes(1);
  });
  it('TEN-09: platform admin can delete without a storeId', async () => {
    await remove(productB, undefined, bearer(admin, Role.ADMIN)).expect(200);
    expect(products.remove).toHaveBeenCalledTimes(1);
  });
  it('TEN-10: body-only storeId still works after ValidationPipe strips it', async () => {
    await patch(productA, undefined, bearer(), {
      price: 3000,
      storeId: storeA,
    }).expect(200);
    expect(products.save).toHaveBeenCalledTimes(1);
  });
  it('TEN-11: conflicting body and query cannot authorize a foreign product', async () => {
    await patch(productB, storeB, bearer(), {
      price: 3000,
      storeId: storeA,
    }).expect(403);
    noMutation();
  });
  it('rejects a malformed product ID before persistence', async () => {
    await patch('invalid-product-id', storeA).expect(400);
    noMutation();
  });

  it('TEN-12: missing product still returns 404', async () => {
    await patch(missingProduct, storeA).expect(404);
    noMutation();
  });
});
