import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import request = require('supertest');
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

describe('Coupon business validation (real JWT/controller/service; mock persistence)', () => {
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
        (p) =>
          where.id.value.includes(p.id) &&
          (where.storeId === undefined || p.storeId === where.storeId),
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

  const future = () => new Date(Date.now() + 86400000).toISOString();
  const past = () => new Date(Date.now() - 86400000).toISOString();
  const invalidCreate = async (data: any) => {
    await expect(
      service.create(storeA, { ...input(), ...data }, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noWrites();
  };
  const invalidPatch = async (data: any) => {
    await expect(
      service.update(storeA, couponA, data, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noWrites();
  };
  const evaluate = () => service.evaluateCoupon(storeA, ' old ', 1000);
  afterEach(() => jest.restoreAllMocks());

  it.each([
    { discountValue: -1 },
    { discountValue: 0 },
    { discountValue: 101 },
    { discountValue: NaN },
    { discountValue: Infinity },
    { discountValue: '10' },
    { discountValue: null },
    { discountValue: 1.001 },
    { discountType: 'UNKNOWN' },
    { discountType: 'FIXED', discountValue: 100000000 },
  ])('CV-01 invalid direct creation %p rejected', invalidCreate);
  it.each([
    { minOrderAmount: -1 },
    { minOrderAmount: 1.001 },
    { minOrderAmount: 100000000 },
    { maxDiscountAmount: -1 },
    { maxDiscountAmount: Infinity },
    { maxUses: 1.5 },
    { maxUses: 0 },
    { maxUses: 2147483648 },
    { everyNthItem: 0 },
    { everyNthItem: 1.5 },
    { everyNthItem: 2147483648 },
    { isActive: 'false' },
    { isActive: null },
  ])('CV-02 invalid optional setting %p rejected', invalidCreate);
  it.each(['   ', '\nCODE', 'ß'.repeat(33), 42])(
    'CV-03 invalid normalized code %p rejected',
    async (code) => invalidCreate({ code }),
  );
  it.each(['invalid', '2027-02-30T12:00:00Z', '2027-11-01T12:00:00'])(
    'CV-04 invalid or ambiguous expiry %s rejected',
    async (expiresAt) => invalidCreate({ expiresAt }),
  );
  it('CV-05 active creation with past expiry blocked', async () =>
    invalidCreate({ expiresAt: past() }));
  it('CV-06 inactive expired coupon can be stored', async () => {
    const r = await service.create(
      storeA,
      { ...input(), isActive: false, expiresAt: past() },
      owner,
    );
    expect(r.isActive).toBe(false);
    expect(r.expiresAt).toBeInstanceOf(Date);
  });
  it('CV-07 valid normalized code and maximum percentage', async () => {
    await create({
      ...input(),
      code: '  welcome10  ',
      discountValue: 100,
      maxUses: 5,
      everyNthItem: 1,
      expiresAt: future(),
    }).expect(201);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'WELCOME10',
        discountValue: 100,
        usedCount: 0,
        everyNthItem: null,
      }),
    );
  });
  it('CV-08 valid maximum fixed numeric(10,2) amount', async () => {
    const r = await service.create(
      storeA,
      {
        ...input(),
        discountType: 'FIXED',
        discountValue: 99999999.99,
        minOrderAmount: 0,
        maxDiscountAmount: 0,
      },
      owner,
    );
    expect(r.discountValue).toBe(99999999.99);
  });
  it('CV-09 type-only update must validate persisted discount value', async () => {
    Object.assign(rows[0], { discountType: 'FIXED', discountValue: '500.00' });
    await invalidPatch({ discountType: 'PERCENTAGE' });
  });
  it('CV-10 type and value updated together valid', async () => {
    Object.assign(rows[0], { discountType: 'FIXED', discountValue: '500.00' });
    const r = await service.update(
      storeA,
      couponA,
      { discountType: 'PERCENTAGE', discountValue: 20 },
      owner,
    );
    expect(r).toMatchObject({
      discountType: 'PERCENTAGE',
      discountValue: 20,
      usedCount: 3,
    });
  });
  it.each([
    { discountValue: null },
    { discountType: null },
    { isActive: null },
    { maxUses: 1.5 },
    { everyNthItem: 0 },
    { discountValue: -10 },
  ])('CV-11 invalid partial update %p rejected', invalidPatch);
  it('CV-12 optional fields may be cleared', async () => {
    Object.assign(rows[0], {
      maxUses: 5,
      minOrderAmount: '100.00',
      maxDiscountAmount: '20.00',
      everyNthItem: 2,
      expiresAt: new Date(future()),
    });
    const r = await service.update(
      storeA,
      couponA,
      {
        maxUses: null,
        minOrderAmount: null,
        maxDiscountAmount: null,
        everyNthItem: null,
        expiresAt: null,
      },
      owner,
    );
    expect(r).toMatchObject({
      maxUses: null,
      minOrderAmount: null,
      maxDiscountAmount: null,
      everyNthItem: null,
      expiresAt: null,
      usedCount: 3,
    });
  });
  it('CV-13 corrupt legacy coupon can be disabled without rewriting values', async () => {
    Object.assign(rows[0], { discountValue: -1, expiresAt: new Date(past()) });
    const r = await service.update(storeA, couponA, { isActive: false }, owner);
    expect(r).toMatchObject({
      isActive: false,
      discountValue: -1,
      expiresAt: rows[0].expiresAt,
    });
  });
  it('CV-14 corrupt legacy coupon cannot reactivate', async () => {
    Object.assign(rows[0], { discountValue: -1, isActive: false });
    await invalidPatch({ isActive: true });
  });
  it('CV-15 expired coupon cannot reactivate without new expiry', async () => {
    Object.assign(rows[0], { isActive: false, expiresAt: new Date(past()) });
    await invalidPatch({ isActive: true });
  });
  it('CV-16 expired coupon can reactivate with new expiry', async () => {
    Object.assign(rows[0], { isActive: false, expiresAt: new Date(past()) });
    const expiresAt = future();
    const r = await service.update(
      storeA,
      couponA,
      { isActive: true, expiresAt },
      owner,
    );
    expect(r.isActive).toBe(true);
    expect(r.expiresAt?.toISOString()).toBe(expiresAt);
  });
  it.each([
    { discountValue: -1 },
    { discountValue: 0 },
    { discountValue: 'NaN' },
    { discountValue: '101.00' },
    { discountType: 'UNKNOWN' },
    { scope: 'UNKNOWN' },
    { scope: 'CATEGORY', categoryId: null },
    { scope: 'SPECIFIC_PRODUCTS', productIds: [] },
    { expiresAt: new Date(NaN) },
    { minOrderAmount: -1 },
    { maxDiscountAmount: -1 },
    { maxUses: 1.5 },
    { everyNthItem: 0 },
    { usedCount: -1 },
    { usedCount: 2147483647 },
    { isActive: 'true' },
  ])(
    'CV-17 corrupt persisted coupon %p rejected during evaluation',
    async (data) => {
      Object.assign(rows[0], data);
      await expect(evaluate()).rejects.toBeInstanceOf(BadRequestException);
      noWrites();
    },
  );
  it('CV-18 expiry at exact current instant is expired', async () => {
    const instant = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(instant);
    rows[0].expiresAt = new Date(instant);
    await expect(evaluate()).rejects.toBeInstanceOf(BadRequestException);
  });
  it('CV-19 valid decimal database strings and percentage cap', async () => {
    Object.assign(rows[0], {
      discountValue: '12.50',
      minOrderAmount: '100.00',
      maxDiscountAmount: '50.00',
    });
    expect(await evaluate()).toMatchObject({
      discountAmount: 50,
      finalTotal: 950,
    });
  });
  it('CV-20 valid fixed discount capped by eligible subtotal', async () => {
    Object.assign(rows[0], { discountType: 'FIXED', discountValue: '1500.00' });
    expect(await evaluate()).toMatchObject({
      discountAmount: 1000,
      finalTotal: 0,
    });
  });
  it('CV-21 existing normalized code conflicts in same tenant', async () => {
    await expect(
      service.create(storeA, { ...input(), code: ' old ' }, owner),
    ).rejects.toBeInstanceOf(ConflictException);
    noWrites();
  });
  it('CV-22 database unique violation on create becomes conflict', async () => {
    repo.save.mockRejectedValueOnce({ code: '23505' });
    await expect(service.create(storeA, input(), owner)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it('CV-23 database unique violation on update becomes conflict', async () => {
    repo.save.mockRejectedValueOnce({ driverError: { code: '23505' } });
    await expect(
      service.update(storeA, couponA, { code: 'NEW' }, owner),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('CV-24 unrelated persistence error is not disguised as conflict', async () => {
    const error = new Error('database unavailable');
    repo.save.mockRejectedValueOnce(error);
    await expect(service.create(storeA, input(), owner)).rejects.toBe(error);
  });
  it.each([
    { maxUses: 1.5 },
    { discountValue: 1.001 },
    { expiresAt: '2027-02-30T12:00:00Z' },
    { code: '   ' },
  ])('CV-25 HTTP rejects invalid create %p', async (data) => {
    await create({ ...input(), ...data }).expect(400);
    noWrites();
  });
  it('CV-26 HTTP patch rejects null required discount', async () => {
    await patch({ discountValue: null }).expect(400);
    noWrites();
  });
  it('CV-27 reaching usage limit still rejects', async () => {
    rows[0].maxUses = 3;
    await expect(evaluate()).rejects.toBeInstanceOf(BadRequestException);
  });
  it('CV-28 lowering maxUses below already consumed count stops future redemption', async () => {
    const r = await service.update(storeA, couponA, { maxUses: 2 }, owner);
    expect(r).toMatchObject({ maxUses: 2, usedCount: 3 });
    rows[0] = { ...r };
    await expect(evaluate()).rejects.toBeInstanceOf(BadRequestException);
  });
  it('CV-29 category nth eligibility calculation preserved', async () => {
    Object.assign(rows[0], {
      scope: 'CATEGORY',
      categoryId: catA,
      everyNthItem: 2,
    });
    productRepo.find.mockResolvedValue([{ id: prodA, category: { id: catA } }]);
    expect(
      await service.evaluateCoupon(storeA, 'OLD', 4000, [
        { productId: prodA, unitPrice: 1000, quantity: 3 },
        { productId: prodB, unitPrice: 1000, quantity: 1 },
      ]),
    ).toMatchObject({
      eligibleUnitsByItem: [1, 0],
      discountAmount: 100,
      finalTotal: 3900,
    });
  });
});
