import {
  BadRequestException,
  ForbiddenException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import request = require('supertest');
import { In } from 'typeorm';
import { CouponController } from '../coupon/coupon.controller';
import { CouponService } from '../coupon/coupon.service';
import { Coupon } from '../coupon/entities/coupon.entity';
import { Product } from '../product/entities/product.entity';
import { Category } from '../category/entities/category.entity';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { StoreAccessService } from '../store-team/store-access.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';

const storeA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const storeB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const couponA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const couponB = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const catA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const catB = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const prodA = '11111111-1111-4111-8111-111111111111';
const prodB = '22222222-2222-4222-8222-222222222222';
const missing = '33333333-3333-4333-8333-333333333333';
const owner = { userId: 'owner-a', role: 'store_owner' };
const member = { userId: 'member-a', role: 'user' };
const buyer = { userId: 'buyer-a', role: 'user' };
const admin = { userId: 'admin-a', role: 'admin' };
const key = 'synthetic-jwt-key-for-coupon-tenant-tests-only';
const input = () => ({
  code: ' new ',
  discountType: 'PERCENTAGE' as const,
  discountValue: 10,
  scope: 'ALL_PRODUCTS' as const,
});
const fixture = (id: string, storeId: string) => ({
  id,
  storeId,
  code: 'OLD',
  discountType: 'PERCENTAGE',
  discountValue: 10,
  scope: 'ALL_PRODUCTS',
  categoryId: null,
  productIds: null,
  usedCount: 3,
  isActive: true,
});

describe('Coupon tenant management (real JWT/controller/service; mock repositories and store permission service)', () => {
  let app: INestApplication,
    jwt: JwtService,
    service: CouponService,
    rows: any[];
  const categoryRepo = { findOne: jest.fn() };
  const products = [
    { id: prodA, storeId: storeA },
    { id: prodB, storeId: storeB },
  ];
  const productRepo = { find: jest.fn() };
  const repo = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    manager: { getRepository: jest.fn(), transaction: jest.fn() },
  };
  const stores = { findOne: jest.fn() };
  const team = { validateStoreAccess: jest.fn() };
  const settings = { getSettings: jest.fn() };
  beforeAll(async () => {
    service = new CouponService(
      repo as any,
      productRepo as any,
      stores as any,
      team as any,
    );
    const mod = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: key,
          signOptions: { algorithm: 'HS256' },
        }),
      ],
      controllers: [CouponController],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'JWT_SECRET' ? key : undefined),
          },
        },
        { provide: CouponService, useValue: service },
        { provide: StoreAccessService, useValue: team },
        { provide: SystemSettingsService, useValue: settings },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = mod.get(JwtService);
  });
  beforeEach(() => {
    jest.resetAllMocks();
    rows = [fixture(couponA, storeA), fixture(couponB, storeB)];
    // This lookup deliberately does not authorize: permission must be checked by CouponService.
    stores.findOne.mockImplementation(async (id) =>
      [storeA, storeB].includes(id) ? { id } : null,
    );
    team.validateStoreAccess.mockImplementation(
      async (id, actor, permission) => {
        if (
          id === storeA &&
          [owner.userId, member.userId].includes(actor?.userId) &&
          permission === 'canManageProducts'
        )
          return true;
        throw new ForbiddenException();
      },
    );
    repo.findOne.mockImplementation(async ({ where }) => {
      const row = rows.find((r) =>
        Object.entries(where).every(([k, v]) => r[k] === v),
      );
      return row ? { ...row } : null;
    });
    repo.find.mockImplementation(async ({ where }) =>
      rows
        .filter((r) => Object.entries(where).every(([k, v]) => r[k] === v))
        .map((r) => ({ ...r })),
    );
    repo.create.mockImplementation((x) => ({ ...x }));
    repo.save.mockImplementation(async (x) => ({ ...x, id: x.id ?? missing }));
    repo.remove.mockResolvedValue(undefined);
    repo.manager.getRepository.mockImplementation((entity) => {
      if (entity === Coupon) return repo;
      if (entity === Product) return productRepo;
      expect(entity).toBe(Category);
      return categoryRepo;
    });
    repo.manager.transaction.mockImplementation(async (callback) =>
      callback(repo.manager),
    );
    categoryRepo.findOne.mockImplementation(async ({ where }) =>
      (where.id === catA && where.store.id === storeA) ||
      (where.id === catB && where.store.id === storeB)
        ? { id: where.id }
        : null,
    );
    productRepo.find.mockImplementation(async ({ where }) =>
      products.filter(
        (p) => where.id.value.includes(p.id) && p.storeId === where.storeId,
      ),
    );
    settings.getSettings.mockResolvedValue({ maintenance_mode: false });
  });
  afterAll(async () => {
    await app.close();
  });
  const auth = (r: request.Test, actor: any = owner) =>
    r.set(
      'Authorization',
      `Bearer ${jwt.sign({ sub: actor.userId, role: actor.role })}`,
    );
  const http = () => request(app.getHttpServer());
  const path = (id = couponA, store = storeA) =>
    `/coupon/${id}?storeId=${store}`;
  const create = (body: any, actor = owner) =>
    auth(http().post(`/coupon/store/${storeA}`), actor).send(body);
  const patch = (body: any, actor = owner) =>
    auth(http().patch(path()), actor).send(body);
  const noWrites = () => {
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
  };
  const operation = (op: string, actor: any) =>
    op === 'list'
      ? service.findAllByStore(storeA, actor)
      : op === 'create'
        ? service.create(storeA, input(), actor)
        : op === 'update'
          ? service.update(storeA, couponA, { isActive: false }, actor)
          : service.remove(storeA, couponA, actor);

  it.each(['list', 'create', 'update', 'delete', 'global'])(
    'CT-01 %s requires JWT',
    async (op) => {
      const r =
        op === 'list'
          ? http().get(`/coupon/store/${storeA}`)
          : op === 'create'
            ? http().post(`/coupon/store/${storeA}`).send(input())
            : op === 'update'
              ? http().patch(path()).send({ isActive: false })
              : op === 'delete'
                ? http().delete(path())
                : http().get('/coupon/admin/all');
      await r.expect(401);
      expect(repo.find).not.toHaveBeenCalled();
      noWrites();
    },
  );
  it.each(['list', 'create', 'update', 'delete'])(
    'CT-02 %s rejects unauthorized store member',
    async (op) => {
      await expect(operation(op, buyer)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      noWrites();
      expect(repo.find).not.toHaveBeenCalled();
    },
  );
  it('CT-03 own store cannot update foreign coupon', async () => {
    await auth(http().patch(path(couponB)))
      .send({ isActive: false })
      .expect(404);
    noWrites();
  });
  it('CT-04 own store cannot delete foreign coupon', async () => {
    await auth(http().delete(path(couponB))).expect(404);
    noWrites();
  });
  it('CT-05 authorized member list is tenant scoped', async () => {
    const r = await auth(http().get(`/coupon/store/${storeA}`), member).expect(
      200,
    );
    expect(r.body.map((x: any) => x.id)).toEqual([couponA]);
  });
  it('CT-06 owner can create; forged server fields are ignored', async () => {
    await create({
      ...input(),
      storeId: storeB,
      id: couponB,
      usedCount: 999,
    }).expect(201);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: storeA, code: 'NEW', usedCount: 0 }),
    );
    expect(repo.save.mock.calls[0][0].id).toBeUndefined();
  });
  it('CT-07 member can modify own coupon', async () => {
    await patch(
      { isActive: false, storeId: storeB, usedCount: 0 },
      member,
    ).expect(200);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId: storeA,
        usedCount: 3,
        isActive: false,
      }),
    );
  });
  it('CT-08 owner can remove own coupon', async () => {
    await auth(http().delete(path()))
      .expect(200)
      .expect({ deleted: true, id: couponA });
    expect(repo.remove).toHaveBeenCalledWith(
      expect.objectContaining({ id: couponA, storeId: storeA }),
    );
  });
  it.each(['list', 'create', 'update', 'delete'])(
    'CT-09 %s rejects absent actor before any lookup',
    async (op) => {
      team.validateStoreAccess.mockResolvedValue(true);
      await expect(operation(op, undefined)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(stores.findOne).not.toHaveBeenCalled();
      noWrites();
    },
  );
  it.each(['list', 'create', 'update', 'delete'])(
    'CT-10 %s fails closed on false permission result',
    async (op) => {
      team.validateStoreAccess.mockResolvedValue(false);
      await expect(operation(op, owner)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(repo.find).not.toHaveBeenCalled();
      noWrites();
    },
  );
  it('CT-11 malformed role array cannot bypass permission', async () => {
    await expect(
      service.findAllByStore(storeB, { userId: buyer.userId, role: ['admin'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.find).not.toHaveBeenCalled();
  });
  // Cast allows exactly the same spec to compile against the original one-argument method.
  const globalList = (actor: any, store?: any) =>
    (service.findAllForAdmin as any)(store, actor);
  it.each([undefined, buyer, owner])(
    'CT-12 global service list rejects nonadmin actor %p',
    async (actor) => {
      await expect(globalList(actor)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(repo.find).not.toHaveBeenCalled();
    },
  );
  it('CT-13 global route rejects nonadmin JWT', async () => {
    await auth(http().get('/coupon/admin/all'), owner).expect(403);
    expect(repo.find).not.toHaveBeenCalled();
  });
  it('CT-14 admin lists all stores and may filter', async () => {
    const all = await auth(http().get('/coupon/admin/all'), admin).expect(200);
    expect(all.body.map((x: any) => x.id)).toEqual([couponA, couponB]);
    const scoped = await auth(
      http().get(`/coupon/admin/all?storeId=${storeB}`),
      { ...admin, role: 'ADMIN' },
    ).expect(200);
    expect(scoped.body.map((x: any) => x.id)).toEqual([couponB]);
  });
  it.each([{ filter: '' }, { filter: 'bad' }, { filter: ['bad'] }])(
    'CT-15 global service rejects malformed filter %p',
    async ({ filter }) => {
      await expect(globalList(admin, filter)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(repo.find).not.toHaveBeenCalled();
    },
  );
  it('CT-16 empty HTTP global filter must not broaden to all stores', async () => {
    await auth(http().get('/coupon/admin/all?storeId='), admin).expect(400);
    expect(repo.find).not.toHaveBeenCalled();
  });
  it.each([catB, missing])(
    'CT-17 create rejects foreign/missing category %s',
    async (categoryId) => {
      await create({ ...input(), scope: 'CATEGORY', categoryId }).expect(400);
      noWrites();
    },
  );
  it.each([
    { productIds: [prodB] },
    { productIds: [prodA, prodB] },
    { productIds: [missing] },
  ])(
    'CT-18 create rejects foreign/missing products %p',
    async ({ productIds }) => {
      await create({
        ...input(),
        scope: 'SPECIFIC_PRODUCTS',
        productIds,
      }).expect(400);
      noWrites();
    },
  );
  it('CT-19 admin cannot attach a foreign category', async () => {
    await create(
      { ...input(), scope: 'CATEGORY', categoryId: catB },
      admin,
    ).expect(400);
    noWrites();
  });
  it('CT-20 legitimate category uses scoped repository lookup', async () => {
    await create({ ...input(), scope: 'CATEGORY', categoryId: catA }).expect(
      201,
    );
    expect(categoryRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: catA, store: { id: storeA } } }),
    );
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: catA, productIds: null }),
    );
  });
  it('CT-21 legitimate products use scoped lookup and normalize duplicates', async () => {
    await create({
      ...input(),
      scope: 'SPECIFIC_PRODUCTS',
      productIds: [prodA, prodA],
    }).expect(201);
    expect(productRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: In([prodA]), storeId: storeA } }),
    );
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: null, productIds: [prodA] }),
    );
  });
  it('CT-22 update rejects foreign category', async () => {
    await patch({ scope: 'CATEGORY', categoryId: catB }).expect(400);
    noWrites();
  });
  it('CT-23 update rejects foreign product for admin', async () => {
    await patch(
      { scope: 'SPECIFIC_PRODUCTS', productIds: [prodB] },
      admin,
    ).expect(400);
    noWrites();
  });
  it('CT-24 update revalidates merged existing scope', async () => {
    Object.assign(rows[0], { scope: 'CATEGORY', categoryId: catA });
    await patch({ categoryId: catB }).expect(400);
    noWrites();
  });
  it('CT-25 switching to all products clears obsolete references', async () => {
    Object.assign(rows[0], {
      scope: 'CATEGORY',
      categoryId: catA,
      productIds: [prodB],
    });
    await patch({ scope: 'ALL_PRODUCTS' }).expect(200);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'ALL_PRODUCTS',
        categoryId: null,
        productIds: null,
      }),
    );
  });
  it('CT-26 changing category scope to specific clears old category', async () => {
    Object.assign(rows[0], { scope: 'CATEGORY', categoryId: catA });
    await patch({ scope: 'SPECIFIC_PRODUCTS', productIds: [prodA] }).expect(
      200,
    );
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'SPECIFIC_PRODUCTS',
        categoryId: null,
        productIds: [prodA],
      }),
    );
  });
  it.each(['CATEGORY', 'SPECIFIC_PRODUCTS'])(
    'CT-27 update rejects new %s scope without required reference',
    async (scope) => {
      await patch({ scope }).expect(400);
      noWrites();
    },
  );
  it('CT-28 invalid legacy reference can still be disabled', async () => {
    Object.assign(rows[0], { scope: 'CATEGORY', categoryId: catB });
    await patch({ isActive: false }).expect(200);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: false }),
    );
  });
  it('CT-29 invalid legacy reference cannot be reactivated', async () => {
    Object.assign(rows[0], {
      scope: 'CATEGORY',
      categoryId: catB,
      isActive: false,
    });
    await patch({ isActive: true }).expect(400);
    noWrites();
  });
  it('CT-30 query scope authorizes update, not unrelated body store', async () => {
    await patch({ storeId: storeB, isActive: false }).expect(200);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: storeA, isActive: false }),
    );
    expect(team.validateStoreAccess).not.toHaveBeenCalledWith(
      storeB,
      expect.anything(),
      'canManageProducts',
    );
  });
  it('CT-31 forged body cannot grant access to foreign query scope', async () => {
    await auth(http().patch(path(couponB, storeB)))
      .send({ storeId: storeA, isActive: false })
      .expect(403);
    noWrites();
  });
  it('CT-32 authenticated management lists disable caching', async () => {
    await auth(http().get(`/coupon/store/${storeA}`))
      .expect(200)
      .expect('Cache-Control', 'no-store');
    await auth(http().get('/coupon/admin/all'), admin)
      .expect(200)
      .expect('Cache-Control', 'no-store');
  });
});
