import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CacheModule } from '@nestjs/cache-manager';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { createJwtOptions, getJwtSecret } from './jwt.config';
import { getRepositoryToken } from '@nestjs/typeorm';
import request = require('supertest');

import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { StorePermissionGuard } from './guards/store-permission.guard';
import { MaintenanceGuard } from './guards/maintenance.guard';
import { ProductController } from '../product/product.controller';
import { ProductService } from '../product/product.service';
import { OrderController } from '../order/order.controller';
import { OrderService } from '../order/order.service';
import { StoreAccessService } from '../store-team/store-access.service';
import { StoreRole } from '../store-team/entities/store-role.entity';
import { StoreMember } from '../store-team/entities/store-member.entity';
import { Store } from '../store/entities/store.entity';
import { User } from '../user/entities/user.entity';
import { Role } from '../user/enum/role.enum';
import { NotificationService } from '../notification/notification.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';

// Isolated test key: never use a production signing key in tests.
const TEST_SECRET = 'isolated-test-key-not-for-production';

// Use the production strategy with an isolated test configuration.
const testConfig = {
  get: (key: string) => (key === 'JWT_SECRET' ? TEST_SECRET : undefined),
} as unknown as ConfigService;

describe('HTTP security integration (mock persistence)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let debugLog: jest.SpyInstance;

  const storeId = 'a11a0000-0000-4000-8000-000000000001';
  const foreignStoreId = 'a11a0000-0000-4000-8000-000000000002';
  const ownerId = 'owner-1';
  const memberId = 'member-1';
  const deniedId = 'member-2';
  const strangerId = 'stranger-1';
  const adminId = 'admin-1';
  const product = { name: 'Test product', price: 2000, stock: 10 };

  const productMock = {
    create: jest.fn(),
    findAll: jest.fn(),
    update: jest.fn(),
  };
  const orderMock = { createPaymentIntent: jest.fn() };
  const storeRepo = { findOne: jest.fn() };
  const memberRepo = { findOne: jest.fn() };
  const settingsMock = { getSettings: jest.fn() };

  const token = (sub: string, role: Role) =>
    jwt.sign({ sub, role, email: 'test@example.invalid' });
  const ownerToken = () => token(ownerId, Role.STORE_OWNER);
  const createProduct = (
    bearer: string,
    target: string,
    body: object = product,
  ) =>
    request(app.getHttpServer())
      .post(`/product/store/${target}`)
      .set('Authorization', `Bearer ${bearer}`)
      .send(body);
  const paymentBody = {
    amount: 2000,
    orderId: 'order-1',
    storeId,
    cartItems: [],
    sessionId: 'session-1',
  };

  beforeAll(async () => {
    debugLog = jest.spyOn(console, 'log').mockImplementation(() => {});
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register(createJwtOptions(testConfig)),
        CacheModule.register(), // in-memory only, no Redis connection
      ],
      controllers: [ProductController, OrderController],
      providers: [
        JwtStrategy,
        JwtAuthGuard,
        RolesGuard,
        StorePermissionGuard,
        MaintenanceGuard,
        { provide: ConfigService, useValue: testConfig },
        StoreAccessService,
        { provide: ProductService, useValue: productMock },
        { provide: OrderService, useValue: orderMock },
        { provide: SystemSettingsService, useValue: settingsMock },
        { provide: getRepositoryToken(Store), useValue: storeRepo },
        { provide: getRepositoryToken(StoreMember), useValue: memberRepo },
        { provide: getRepositoryToken(StoreRole), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: NotificationService, useValue: {} },
        { provide: AuditLogService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication();
    // Match main.ts validation settings.
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = module.get(JwtService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    debugLog.mockImplementation(() => {});
    // Two independent stores and memberships, simulated at repository boundary.
    storeRepo.findOne.mockImplementation(async ({ where }) => {
      if (where.id === storeId) return { id: storeId, owner: { id: ownerId } };
      if (where.id === foreignStoreId)
        return { id: foreignStoreId, owner: { id: 'owner-2' } };
      return null;
    });
    memberRepo.findOne.mockImplementation(async ({ where }) => {
      if (where.store.id !== storeId) return null;
      if (where.user.id === memberId)
        return { role: { canManageProducts: true } };
      if (where.user.id === deniedId)
        return { role: { canManageProducts: false } };
      return null;
    });
    productMock.create.mockImplementation(async (id, dto) => ({
      id: 'product-1',
      storeId: id,
      ...dto,
    }));
    productMock.findAll.mockResolvedValue([]);
    settingsMock.getSettings.mockResolvedValue({
      maintenance_mode: false,
      maintenance_message: 'Karbantartas',
    });
    orderMock.createPaymentIntent.mockResolvedValue({
      clientSecret: 'mock-secret',
    });
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
    } finally {
      debugLog?.mockRestore();
    }
  });

  it('HTTP-01: missing JWT returns 401', async () => {
    await request(app.getHttpServer()).get('/product').expect(401);
    expect(productMock.findAll).not.toHaveBeenCalled();
  });
  it('HTTP-02: malformed JWT returns 401', async () => {
    await request(app.getHttpServer())
      .get('/product')
      .set('Authorization', 'Bearer invalid-token')
      .expect(401);
    expect(productMock.findAll).not.toHaveBeenCalled();
  });
  it('HTTP-03: invalid signature returns 401', async () => {
    const forged = jwt.sign(
      { sub: adminId, role: Role.ADMIN },
      { secret: 'different-test-key' },
    );
    await request(app.getHttpServer())
      .get('/product')
      .set('Authorization', `Bearer ${forged}`)
      .expect(401);
    expect(productMock.findAll).not.toHaveBeenCalled();
  });
  it('HTTP-04: expired JWT returns 401', async () => {
    const expired = jwt.sign(
      { sub: adminId, role: Role.ADMIN },
      { expiresIn: -60 },
    );
    await request(app.getHttpServer())
      .get('/product')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(productMock.findAll).not.toHaveBeenCalled();
  });
  it('HTTP-05: ordinary user cannot access privileged product list', async () => {
    await request(app.getHttpServer())
      .get('/product')
      .set('Authorization', `Bearer ${token(strangerId, Role.USER)}`)
      .expect(403);
    expect(productMock.findAll).not.toHaveBeenCalled();
  });
  it('HTTP-06: administrator can access privileged product list', async () => {
    await request(app.getHttpServer())
      .get('/product')
      .set('Authorization', `Bearer ${token(adminId, Role.ADMIN)}`)
      .expect(200);
    expect(productMock.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ userId: adminId, role: Role.ADMIN }),
      expect.any(Object),
    );
  });
  it('HTTP-07: owner can create a product in own store', async () => {
    await createProduct(ownerToken(), storeId).expect(201);
    expect(productMock.create).toHaveBeenCalledWith(
      storeId,
      expect.objectContaining(product),
      expect.objectContaining({ userId: ownerId }),
    );
  });
  it('HTTP-08: permitted team member can create a product', async () => {
    await createProduct(token(memberId, Role.USER), storeId).expect(201);
    expect(memberRepo.findOne).toHaveBeenCalledWith({
      where: { store: { id: storeId }, user: { id: memberId } },
      relations: ['role'],
    });
    expect(productMock.create).toHaveBeenCalledTimes(1);
  });
  it('HTTP-09: owner cannot create a product in another store', async () => {
    await createProduct(ownerToken(), foreignStoreId).expect(403);
    expect(productMock.create).not.toHaveBeenCalled();
  });
  it('HTTP-10: team member without permission receives 403', async () => {
    await createProduct(token(deniedId, Role.USER), storeId).expect(403);
    expect(productMock.create).not.toHaveBeenCalled();
  });
  it('HTTP-11: nonexistent store returns 404', async () => {
    await createProduct(
      ownerToken(),
      'a11a0000-0000-4000-8000-000000000003',
    ).expect(404);
    expect(productMock.create).not.toHaveBeenCalled();
  });
  it('HTTP-12: invalid price returns 400 before product service', async () => {
    await createProduct(ownerToken(), storeId, {
      ...product,
      price: -1,
    }).expect(400);
    expect(productMock.create).not.toHaveBeenCalled();
  });
  it('HTTP-13: whitelist removes unexpected properties', async () => {
    await createProduct(ownerToken(), storeId, {
      ...product,
      unexpected: 'not-allowed',
    }).expect(201);
    const dto = productMock.create.mock.calls[0][1];
    expect(dto).not.toHaveProperty('unexpected');
    expect(dto).toEqual(expect.objectContaining(product));
  });
  it('HTTP-14: missing store context for product patch returns 400', async () => {
    await request(app.getHttpServer())
      .patch('/product/product-1')
      .set('Authorization', `Bearer ${ownerToken()}`)
      .send({ price: 3000 })
      .expect(400);
    expect(productMock.update).not.toHaveBeenCalled();
  });
  it('HTTP-15: maintenance mode blocks public payment initialization', async () => {
    settingsMock.getSettings.mockResolvedValue({
      maintenance_mode: true,
      maintenance_message: 'Karbantartas',
    });
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .send(paymentBody)
      .expect(503);
    expect(orderMock.createPaymentIntent).not.toHaveBeenCalled();
  });
  it('HTTP-16: payment request reaches mocked service outside maintenance', async () => {
    await request(app.getHttpServer())
      .post('/order/create-payment-intent')
      .send(paymentBody)
      .expect(201)
      .expect({ clientSecret: 'mock-secret' });
    expect(orderMock.createPaymentIntent).toHaveBeenCalledTimes(1);
  });
  it('HTTP-17: authentication does not log the token or decoded payload', async () => {
    const bearer = token(adminId, Role.ADMIN);
    await request(app.getHttpServer())
      .get('/product')
      .set('Authorization', `Bearer ${bearer}`)
      .expect(200);
    expect(debugLog).not.toHaveBeenCalled();
  });
});

describe('JWT configuration', () => {
  const configWith = (value: unknown) =>
    ({ get: () => value }) as unknown as ConfigService;

  it('JWT-CFG-01: signing configuration rejects a missing secret', () => {
    expect(() => createJwtOptions(configWith(undefined))).toThrow('JWT_SECRET');
  });
  it('JWT-CFG-02: verification strategy rejects a missing secret', () => {
    expect(() => new JwtStrategy(configWith(undefined))).toThrow('JWT_SECRET');
  });
  it('JWT-CFG-03: short secrets are rejected', () => {
    expect(() => getJwtSecret(configWith('short'))).toThrow('JWT_SECRET');
  });
  it('JWT-CFG-04: configured secret is used for HS256 signing', () => {
    expect(createJwtOptions(testConfig)).toEqual({
      secret: TEST_SECRET,
      signOptions: { expiresIn: '1h', algorithm: 'HS256' },
    });
  });
});
