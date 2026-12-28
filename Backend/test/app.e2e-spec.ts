import type { NextFunction, Request, Response } from 'express';
import { JwtService } from '@nestjs/jwt';
import { AuditLog } from '../src/modules/audit-log/entities/audit-log.entity';
import { deliverPending } from '../src/modules/audit-log/audited-transaction';
import { readPluginConfig } from '../src/modules/installed-plugin/plugin-config-encryption';
import { InstalledPluginService } from '../src/modules/installed-plugin/installed-plugin.service';
import { InstalledPlugin } from '../src/modules/installed-plugin/entities/installed-plugin.entity';
import { Plugin } from '../src/modules/plugin/entities/plugin.entity';
import { WebhookEvent } from '../src/modules/webhook-event/entities/webhook-event.entity';
import { StoreMember } from '../src/modules/store-team/entities/store-member.entity';
import { StoreRole } from '../src/modules/store-team/entities/store-role.entity';
import { StoreAccessService } from '../src/modules/store-team/store-access.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request, { type Test as HttpTest } from 'supertest';
import { DataSource, In, Repository } from 'typeorm';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import fc from 'fast-check';
import Stripe from 'stripe';
import { ProductReservation } from '../src/modules/product/entities/product-reservation.entity';
import { OrderItem } from '../src/modules/order/entities/order-item.entity';
import { InvoiceService } from '../src/modules/billing/invoice.service';
import { AppModule } from '../src/app.module';
import { PaymentFactory } from '../src/modules/payment/payment.factory';
import { StripeController } from '../src/modules/payment/stripe.controller';
import { StripeConnectAttempt } from '../src/modules/payment/entities/stripe-connect-attempt.entity';
import { NotificationService } from '../src/modules/notification/notification.service';
import { StoreConfig } from '../src/modules/store/entities/store-config';
import { Store } from '../src/modules/store/entities/store.entity';
import { UserService } from '../src/modules/user/user.service';
import { User } from '../src/modules/user/entities/user.entity';
import { Category } from '../src/modules/category/entities/category.entity';
import { Product } from '../src/modules/product/entities/product.entity';
import { ProductService } from '../src/modules/product/product.service';
import { Review } from '../src/modules/review/entities/review.entity';
import { Page } from '../src/modules/page/entities/page.entity';
import { Component } from '../src/modules/component/entities/component.entity';
import { LoginAuditLog } from '../src/modules/auth/entities/login-audit-log.entity';
import { CheckoutAttempt } from '../src/modules/order/entities/checkout-attempt.entity';
import { Notification } from '../src/modules/notification/notification.entity';
import { Coupon } from '../src/modules/coupon/entities/coupon.entity';
import { Order } from '../src/modules/order/entities/order.entity';
import { AnalyticsService } from '../src/modules/analytics/analytics.service';
import { MailService } from '../src/modules/mail/mail.service';
import { PasswordResetService } from '../src/modules/auth/password-reset.service';
import { Role } from '../src/modules/user/enum/role.enum';
import { SystemSetting } from '../src/modules/system-settings/entities/system-setting.entity';

// Match production session uniqueness even when fixture tokens are signed in the same second.
function signFixtureSession(
  jwt: JwtService,
  account: User,
  issuedAt?: number,
): string {
  return jwt.sign({
    sub: account.id,
    role: account.role,
    pv: account.passwordVersion ?? 0,
    ...(issuedAt === undefined ? {} : { iat: issuedAt }),
    jti: randomUUID(),
  });
}

describe('Store and authentication HTTP contracts', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: User;
  let store: Store;
  let foreignStore: Store;
  let foreignOwner: User;
  let token: string;
  const observedRoutes = new Set<string>();
  const sendPasswordReset = jest.fn().mockResolvedValue(undefined);
  const sendStoreContact = jest.fn().mockResolvedValue(undefined);
  const password = 'Local-E2E-password';

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({
        sendPasswordReset,
        sendStoreContact,
        sendOrderConfirmation: jest.fn().mockResolvedValue(undefined),
      })
      .compile();
    app = module.createNestApplication({ rawBody: true });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    // Supertest sends every request from loopback. Keep the real Redis limiter
    // and its effective client identity, but isolate independently run suites.
    const fixtureAddress = `fd00::${randomBytes(8).toString('hex').match(/.{4}/g)?.join(':')}`;
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.defineProperty(req, 'ip', { value: fixtureAddress });
      next();
    });
    if (process.env.E2E_ROUTE_REPORT === '1') {
      app.use((req: Request, res: Response, next: NextFunction) => {
        res.once('finish', () => {
          if (typeof req.route?.path === 'string')
            observedRoutes.add(`${req.method} ${req.route.path}`);
        });
        next();
      });
    }
    await app.init();
    dataSource = app.get(DataSource);
    const key = randomUUID();
    owner = await dataSource.getRepository(User).save({
      email: `owner-${key}@example.test`,
      password: await bcrypt.hash(password, 4),
      role: Role.STORE_OWNER,
    });
    store = await dataSource
      .getRepository(Store)
      .save({ name: key, slug: key, owner });
    foreignOwner = await dataSource.getRepository(User).save({
      email: `foreign-${key}@example.test`,
      password: await bcrypt.hash(password, 4),
      role: Role.STORE_OWNER,
    });
    foreignStore = await dataSource.getRepository(Store).save({
      name: `foreign-${key}`,
      slug: `foreign-${key}`,
      owner: foreignOwner,
    });
    const { body: login } = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: owner.email, password })
      .expect(201);
    token = login.access_token;
  });

  afterAll(async () => {
    try {
      for (const testStore of [store, foreignStore]) {
        if (testStore)
          await dataSource
            .getRepository(Product)
            .delete({ storeId: testStore.id });
      }
      if (foreignStore)
        await dataSource.getRepository(Store).delete(foreignStore.id);
      if (foreignOwner)
        await dataSource.getRepository(User).delete(foreignOwner.id);
      if (store) {
        const orders = await dataSource
          .getRepository(Order)
          .findBy({ store_id: store.id });
        if (orders.length)
          await dataSource
            .getRepository(CheckoutAttempt)
            .delete({ orderId: In(orders.map((order) => order.id)) });
        await dataSource
          .getRepository(Notification)
          .delete({ store_id: store.id });
        await dataSource.getRepository(Order).delete({ store_id: store.id });
        await dataSource.getRepository(Store).delete(store.id);
      }
      if (owner) {
        await dataSource
          .getRepository(LoginAuditLog)
          .delete({ attemptedEmail: owner.email });
        await dataSource.getRepository(User).delete(owner.id);
      }
    } finally {
      if (observedRoutes.size)
        console.log(
          'HTTP_ROUTE_REPORT',
          JSON.stringify([...observedRoutes].sort()),
        );
      await app?.close();
    }
  }, 20_000);

  it('exposes unprivileged liveness and readiness without connection details', async () => {
    const http = request(app.getHttpServer());
    await http
      .get('/health/live')
      .expect('Cache-Control', 'no-store')
      .expect(200, { status: 'ok' });
    await http
      .get('/health/ready')
      .expect('Cache-Control', 'no-store')
      .expect(200, {
        status: 'ready',
        checks: { postgres: 'up', redis: 'up' },
      });
  });

  it('returns public store data on both lookup routes', async () => {
    for (const path of [`/store/${store.id}`, `/store/by-slug/${store.slug}`]) {
      const { body } = await request(app.getHttpServer()).get(path).expect(200);
      expect(body).toMatchObject({
        id: store.id,
        name: store.name,
        slug: store.slug,
        products: [],
      });
      expect(body).not.toHaveProperty('owner');
      expect(body).not.toHaveProperty('stripe_account_id');
    }
  });

  it('registers a customer, rejects duplicates, and persists an authenticated owner’s store', async () => {
    const http = request(app.getHttpServer());
    const key = randomUUID();
    const email = `registered-${key}@example.test`;
    const payload = { email, username: `buyer-${key}`, password };
    const users = dataSource.getRepository(User);
    const stores = dataSource.getRepository(Store);
    const name = `Árvíz ${key}`;
    const slug = `arviz-${key}`;
    try {
      await http
        .post('/user')
        .send({ ...payload, email: 'invalid' })
        .expect(400);
      const { body: registered } = await http
        .post('/user')
        .send(payload)
        .expect(201);
      expect(registered).toMatchObject({ email, role: Role.USER });
      expect(registered).not.toHaveProperty('password');
      await http.post('/user').send(payload).expect(409);
      expect(await users.countBy({ email })).toBe(1);
      const { body: login } = await http
        .post('/auth/login')
        .send({ email, password })
        .expect(201);
      await http.post('/store').send({ name }).expect(401);
      await http
        .post('/store')
        .auth(login.access_token, { type: 'bearer' })
        .send({ name })
        .expect(403);
      await http
        .post('/store')
        .auth(token, { type: 'bearer' })
        .send({ name: 'x' })
        .expect(400);
      await http
        .post('/store')
        .auth(token, { type: 'bearer' })
        .send({ name: '   ' })
        .expect(400);
      await http
        .post('/store')
        .auth(token, { type: 'bearer' })
        .send({ name, slug: '%%%' })
        .expect(400);
      const { body: created } = await http
        .post('/store')
        .auth(token, { type: 'bearer' })
        .send({ name })
        .expect(201);
      expect(created).toMatchObject({ name, slug, owner: { id: owner.id } });
      const persisted = await stores.findOneOrFail({
        where: { id: created.id },
        relations: ['owner', 'config'],
      });
      expect(persisted.owner.id).toBe(owner.id);
      expect(persisted.config.primaryColor).toBe('#3b82f6');
      await http
        .post('/store')
        .auth(token, { type: 'bearer' })
        .send({ name })
        .expect(409);
      await http
        .post('/store')
        .auth(token, { type: 'bearer' })
        .send({ name, slug: `${slug}-other` })
        .expect(409);
      expect(await stores.countBy({ slug })).toBe(1);
    } finally {
      await stores.delete({ name });
      await dataSource
        .getRepository(LoginAuditLog)
        .delete({ attemptedEmail: email });
      await users.delete({ email });
    }
  });

  it('preserves public page scoping and authenticated legacy catalog response shapes', async () => {
    const http = request(app.getHttpServer());
    const pageRepo = dataSource.getRepository(Page);
    const categories = dataSource.getRepository(Category);
    const products = dataSource.getRepository(Product);
    const fixture = randomUUID();
    const [page, foreignPage] = await pageRepo.save(
      [store, foreignStore].map((shop) => ({
        storeId: shop.id,
        title: fixture,
        slug: fixture,
      })),
    );
    const category = await categories.save({
      store,
      name: fixture,
      slug: fixture,
    });
    const product = await products.save({
      storeId: store.id,
      categoryId: category.id,
      stock: 5,
      name: fixture,
      price: 250,
    });
    const list = `/product/store/${store.id}`;
    const detail = `/product/${product.id}`;
    const bearer = { type: 'bearer' as const };
    try {
      const { body: pages } = await http
        .get(`/page/store/${store.id}`)
        .expect(200);
      expect(pages).toEqual([
        expect.objectContaining({ id: page.id, storeId: store.id }),
      ]);
      expect(pages[0]).not.toHaveProperty('store');
      expect(pages.some((record: Page) => record.id === foreignPage.id)).toBe(
        false,
      );
      await http.get('/page/store/invalid').expect(400);
      await http.get(list).expect(401);
      await http.get(detail).expect(401);
      await http.get('/product/invalid').auth(token, bearer).expect(400);
      await http
        .get(`/product/${randomUUID()}`)
        .auth(token, bearer)
        .expect(404);
      const { body: catalog } = await http
        .get(list)
        .auth(token, bearer)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(catalog).toEqual([
        expect.objectContaining({
          id: product.id,
          stock: 5,
          category: expect.objectContaining({
            id: category.id,
            name: fixture,
            slug: fixture,
          }),
        }),
      ]);
      const { body } = await http
        .get(detail)
        .auth(token, bearer)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(body).toMatchObject({
        id: product.id,
        store: { id: store.id, name: store.name },
      });
      expect(body.store).not.toHaveProperty('owner');
      await products.update(product.id, { stock: 4 });
      await http
        .get(detail)
        .auth(token, bearer)
        .expect(200)
        .expect(({ body }) => expect(body.stock).toBe(4));
    } finally {
      await products.delete(product.id);
      await categories.delete(category.id);
      await pageRepo.delete([page.id, foreignPage.id]);
    }
  });

  it('reads current platform settings after an independent database write', async () => {
    const http = request(app.getHttpServer());
    const settings = dataSource.getRepository(SystemSetting);
    const before = await http
      .get('/system-settings')
      .expect(200)
      .expect('Cache-Control', 'no-store');
    const updated = `Maintenance fixture ${randomUUID()}`;
    try {
      await settings.update({ id: 1 }, { maintenance_message: updated });
      await http
        .get('/system-settings')
        .expect(200)
        .expect({ ...before.body, maintenance_message: updated });
      await http
        .patch('/system-settings')
        .auth(token, { type: 'bearer' })
        .send({ maintenance_message: 'unauthorized' })
        .expect(403);
    } finally {
      await settings.update(
        { id: 1 },
        { maintenance_message: before.body.maintenance_message },
      );
    }
  });

  it('merges disjoint platform settings writes and rejects out-of-range values without a partial update', async () => {
    const http = request(app.getHttpServer());
    const settings = dataSource.getRepository(SystemSetting);
    const users = dataSource.getRepository(User);
    const admin = await users.save({
      email: `${randomUUID()}@example.test`,
      password: 'unused',
      role: Role.ADMIN,
    });
    const adminToken = signFixtureSession(app.get(JwtService), admin);
    const bearer = { type: 'bearer' as const };
    const previous = await settings.findOneByOrFail({ id: 1 });
    const changes = {
      cart_reservation_minutes: 31,
      marketing_cooldown_days: 9,
    };
    try {
      await Promise.all(
        Object.entries(changes).map(([field, value]) =>
          http
            .patch('/system-settings')
            .auth(adminToken, bearer)
            .send({ [field]: value })
            .expect(200),
        ),
      );
      await http
        .patch('/system-settings')
        .auth(adminToken, bearer)
        .send({
          maintenance_message: 'must not persist',
          marketing_cooldown_days: 366,
        })
        .expect(400);
      expect(await settings.findOneByOrFail({ id: 1 })).toEqual({
        ...previous,
        ...changes,
      });
    } finally {
      await settings.update({ id: 1 }, previous);
      await users.delete(admin.id);
    }
  });

  it('projects only the selected product from the requested public store', async () => {
    const categories = dataSource.getRepository(Category);
    const products = dataSource.getRepository(Product);
    const fixture = randomUUID();
    const [local, other] = await categories.save(
      [store, foreignStore].map((shop) => ({
        name: fixture,
        slug: fixture,
        store: shop,
      })),
    );
    const [selected, sibling, foreign] = await products.save([
      {
        name: 'Selected',
        price: 250,
        stock: 4,
        storeId: store.id,
        categoryId: local.id,
      },
      { name: 'Sibling', price: 300, storeId: store.id, categoryId: local.id },
      {
        name: 'Other store',
        price: 400,
        storeId: foreignStore.id,
        categoryId: other.id,
      },
    ]);
    try {
      const http = request(app.getHttpServer());
      for (const path of [
        `/store/${store.id}`,
        `/store/by-slug/${store.slug}`,
      ]) {
        const full = await http.get(path).expect(200);
        const filtered = await http
          .get(path)
          .query({ productId: selected.id })
          .expect(200);
        expect(filtered.body).toEqual({
          ...full.body,
          products: full.body.products.filter(
            (row: Product) => row.id === selected.id,
          ),
        });
        expect(filtered.body.products).toHaveLength(1);
        await http
          .get(path)
          .query({ productId: foreign.id })
          .expect(200)
          .expect(({ body }) => expect(body.products).toEqual([]));
        await http
          .get(path)
          .query({ productId: selected.id, includeProducts: false })
          .expect(200)
          .expect(({ body }) => expect(body.products).toEqual([]));
        await http.get(path).query({ productId: 'invalid' }).expect(400);
        await http
          .get(path)
          .query({ productId: [selected.id, sibling.id] })
          .expect(400);
      }
      const cardPath = `/store/${store.id}/catalog-cards`;
      await products.update(selected.id, {
        images: ['https://example.test/thumbnail.jpg'],
        description: 'Full description',
      });
      const { body: cards } = await http
        .post(cardPath)
        .send({ ids: [foreign.id, selected.id, selected.id, randomUUID()] })
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(cards).toEqual([
        {
          id: selected.id,
          name: selected.name,
          price: '250.00',
          compareAtPrice: null,
          imageUrl: 'https://example.test/thumbnail.jpg',
          categoryId: local.id,
          createdAt: expect.any(String),
        },
      ]);
      await products.update(selected.id, {
        price: 275,
        imageUrl: 'https://example.test/main.jpg',
      });
      await http
        .post(cardPath)
        .send({ ids: [selected.id] })
        .expect(200)
        .expect(({ body }) =>
          expect(body[0]).toMatchObject({
            price: '275.00',
            imageUrl: 'https://example.test/main.jpg',
          }),
        );
      await http
        .post(cardPath)
        .query({ includeCategory: true })
        .send({ ids: [selected.id, foreign.id] })
        .expect(200)
        .expect(({ body }) =>
          expect(body).toEqual([
            expect.objectContaining({
              id: selected.id,
              categoryName: local.name,
            }),
          ]),
        );
      await products.update(selected.id, { categoryId: other.id });
      await http
        .post(cardPath)
        .query({ includeCategory: true })
        .send({ ids: [selected.id] })
        .expect(200)
        .expect(({ body }) => expect(body[0].categoryName).toBeNull());
      await http
        .post(cardPath)
        .send({ ids: [] })
        .expect(200)
        .expect(({ body }) => expect(body).toEqual([]));
      await http
        .post(cardPath)
        .send({ ids: ['invalid'] })
        .expect(400);
      await http
        .post(cardPath)
        .send({ ids: Array(101).fill(selected.id) })
        .expect(400);
    } finally {
      await products.delete([selected.id, sibling.id, foreign.id]);
      await categories.delete([local.id, other.id]);
    }
  });

  it('authenticates the owner and retains management data without a password hash', async () => {
    expect(typeof token).toBe('string');
    const { body: stores } = await request(app.getHttpServer())
      .get('/store/my-stores')
      .auth(token, { type: 'bearer' })
      .expect(200);
    const managed = stores.find((row: Store) => row.id === store.id);
    expect(managed.owner).toMatchObject({ id: owner.id, email: owner.email });
    expect(managed.owner).not.toHaveProperty('password');
  });

  it('keeps owner filters within the authenticated tenant', async () => {
    const response = await request(app.getHttpServer())
      .get('/store')
      .query({ ownerId: foreignOwner.id })
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(response.body).toEqual([]);
    const own = await request(app.getHttpServer())
      .get('/store')
      .query({ ownerId: owner.id })
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(own.body.map((row: Store) => row.id)).toEqual([store.id]);
  });

  it('preserves the published slug when a store update omits it with null', async () => {
    const http = request(app.getHttpServer());
    const stores = dataSource.getRepository(Store);
    const name = `Nullable slug ${randomUUID()}`;
    const fixture = await stores.save({ name, slug: randomUUID(), owner });
    const updatedName = `${name} renamed`;
    try {
      await http
        .patch(`/store/${fixture.id}`)
        .auth(token, { type: 'bearer' })
        .send({ name: updatedName, slug: null })
        .expect(200);
      await http
        .get(`/store/by-slug/${fixture.slug}`)
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            id: fixture.id,
            name: updatedName,
            slug: fixture.slug,
          });
        });
    } finally {
      await stores.delete(fixture.id);
    }
  });

  it('projects only products from the requested public category and store', async () => {
    const categories = dataSource.getRepository(Category);
    const products = dataSource.getRepository(Product);
    const label = randomUUID();
    const category = await categories.save({ store, name: label, slug: label });
    const product = await products.save({
      storeId: store.id,
      categoryId: category.id,
      name: label,
      price: 500,
      stock: 5,
    });
    const http = request(app.getHttpServer());
    try {
      const prefix = `/store/${store.id}/category/${category.id}/products`;
      await http
        .get(prefix)
        .query({ page: 1, limit: 1 })
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            total: 1,
            items: [{ id: product.id, name: label }],
          });
          expect(body.items[0]).not.toHaveProperty('store');
        });
      await http
        .get(`/store/${foreignStore.id}/category/${category.id}/products`)
        .expect(200)
        .expect(({ body }) => expect(body.items).toEqual([]));
      await http.get(prefix).query({ limit: 101 }).expect(400);
    } finally {
      await products.delete(product.id);
      await categories.delete(category.id);
    }
  });

  it('routes a bounded public contact message only to the selected store owner', async () => {
    const http = request(app.getHttpServer());
    const route = `/store/${store.id}/contact`;
    const message = {
      name: 'Synthetic sender',
      email: 'fixture@example.test',
      message: 'A real text message fixture.',
    };
    sendStoreContact.mockClear();
    await http
      .post(route)
      .send({ ...message, email: 'not-an-email' })
      .expect(400);
    await http.post(`/store/${randomUUID()}/contact`).send(message).expect(404);
    expect(sendStoreContact).not.toHaveBeenCalled();
    await http.post(route).send(message).expect(201, { sent: true });
    expect(sendStoreContact).toHaveBeenLastCalledWith(
      owner.email,
      store.name,
      message,
    );
    await http
      .post(`/store/${foreignStore.id}/contact`)
      .send(message)
      .expect(201, { sent: true });
    expect(sendStoreContact).toHaveBeenLastCalledWith(
      foreignOwner.email,
      foreignStore.name,
      message,
    );
    sendStoreContact.mockRejectedValueOnce(new Error('Synthetic mail failure'));
    await http.post(route).send(message).expect(503);
    expect(sendStoreContact).toHaveBeenCalledTimes(3);
  });

  it('restricts direct category creation to the authenticated tenant', async () => {
    const create = (storeId: string) =>
      request(app.getHttpServer())
        .post('/categories')
        .auth(token, { type: 'bearer' })
        .send({ storeId, name: 'Owner-created category' });
    await create(foreignStore.id).expect(403);
    await create(store.id).expect(201);
    expect(
      await dataSource
        .getRepository(Category)
        .countBy({ store: { id: foreignStore.id } }),
    ).toBe(0);
  });

  it('creates products concurrently under one new category in the owning store', async () => {
    const categoryName = `Concurrent category ${randomUUID()}`;
    const slug = categoryName.toLowerCase().replaceAll(' ', '-');
    const categories = dataSource.getRepository(Category);
    const products = dataSource.getRepository(Product);
    const parallelClients = 8;
    let releaseFirstReads = () => {};
    const firstReads = new Promise<void>((resolve) => {
      releaseFirstReads = resolve;
    });
    let arrivals = 0;
    const findOne = Repository.prototype.findOne;
    const read = jest
      .spyOn(Repository.prototype, 'findOne')
      .mockImplementation(async function (this: Repository<Category>, options) {
        const row = (await Reflect.apply(findOne, this, [
          options,
        ])) as Category | null;
        if (
          this.target === Category &&
          !row &&
          options.where &&
          !Array.isArray(options.where) &&
          options.where.slug === slug &&
          arrivals < parallelClients
        ) {
          if (++arrivals === parallelClients) releaseFirstReads();
          await firstReads;
        }
        return row;
      });
    try {
      const responses = await Promise.all(
        Array.from({ length: parallelClients }, (_, index) =>
          request(app.getHttpServer())
            .post(`/product/store/${store.id}`)
            .auth(token, { type: 'bearer' })
            .send({
              name: `${categoryName} ${index}`,
              price: 2500,
              stock: 7,
              categoryName,
            }),
        ),
      );
      expect(responses.map((response) => response.status)).toEqual(
        Array(parallelClients).fill(201),
      );
      const category = await categories.findOneByOrFail({
        slug,
        store: { id: store.id },
      });
      expect(await categories.countBy({ slug, store: { id: store.id } })).toBe(
        1,
      );
      expect(
        await categories.countBy({ slug, store: { id: foreignStore.id } }),
      ).toBe(0);
      expect(
        await products.countBy({ categoryId: category.id, storeId: store.id }),
      ).toBe(parallelClients);
    } finally {
      releaseFirstReads();
      read.mockRestore();
      const category = await categories.findOneBy({
        slug,
        store: { id: store.id },
      });
      if (category) {
        await products.delete({ categoryId: category.id, storeId: store.id });
        await categories.delete(category.id);
      }
    }
  });

  it('rejects a stale token when the account role has changed', async () => {
    await dataSource.getRepository(User).update(owner.id, { role: Role.USER });
    try {
      await request(app.getHttpServer())
        .get('/store/my-stores')
        .auth(token, { type: 'bearer' })
        .expect(401);
    } finally {
      await dataSource
        .getRepository(User)
        .update(owner.id, { role: Role.STORE_OWNER });
    }
  });

  it('keeps existing components when a replacement fails in PostgreSQL', async () => {
    const page = await dataSource
      .getRepository(Page)
      .save({ storeId: store.id, title: 'Sample', slug: 'sample' });
    const component = await dataSource.getRepository(Component).save({
      pageId: page.id,
      type: 'hero',
      order: 0,
      config: { content: { title: 'Original' } },
    });
    const path = `/component/page/${page.id}/sync`;
    await request(app.getHttpServer())
      .put(path)
      .auth(token, { type: 'bearer' })
      .send([{ type: 'text', order: 1.5, config: {} }])
      .expect(400);
    const save = Repository.prototype.save;
    const failingSave = jest
      .spyOn(Repository.prototype, 'save')
      .mockImplementation(function (
        this: Repository<Component>,
        ...args: Parameters<typeof save>
      ) {
        if (this.target === Component)
          return Promise.reject(
            new Error('Simulated component insert failure'),
          );
        return Reflect.apply(save, this, args);
      });
    try {
      await request(app.getHttpServer())
        .put(path)
        .auth(token, { type: 'bearer' })
        .send([{ type: 'fixture-reject', config: {} }])
        .expect(500);
      expect(
        await dataSource.getRepository(Component).findBy({ pageId: page.id }),
      ).toEqual([component]);
    } finally {
      failingSave.mockRestore();
    }
    const responses = await Promise.all(
      ['hero', 'text'].map((type) =>
        request(app.getHttpServer())
          .put(path)
          .auth(token, { type: 'bearer' })
          .send([{ type, config: {} }])
          .expect(200),
      ),
    );
    expect(responses.map((response) => response.body.length)).toEqual([1, 1]);
    expect(
      await dataSource.getRepository(Component).countBy({ pageId: page.id }),
    ).toBe(1);
  });

  it('atomically saves store configuration, multiple pages and their components', async () => {
    const pages = dataSource.getRepository(Page);
    const [first, second] = await pages.save([
      {
        storeId: store.id,
        title: 'First original',
        slug: 'first-atomic',
        settings: { backgroundColor: '#fff' },
      },
      {
        storeId: store.id,
        title: 'Second original',
        slug: 'second-atomic',
        settings: { backgroundColor: '#fff' },
      },
    ]);
    const foreign = await pages.save({
      storeId: foreignStore.id,
      title: 'Foreign',
      slug: 'foreign',
    });
    const config = dataSource.getRepository(StoreConfig);
    await config.save({ store, primaryColor: '#123456' });
    const origin = dataSource.getRepository(Component);
    await origin.save({ pageId: first.id, type: 'hero', order: 0, config: {} });
    const readComponents = (suffix = '') =>
      request(app.getHttpServer())
        .get(`/component/page/${first.id}${suffix}`)
        .expect(200);
    expect((await readComponents('?preview=fixture')).body).toMatchObject([
      { type: 'hero' },
    ]);
    const body = {
      config: { primaryColor: '#654321' },
      pages: [first, second].map((page) => ({
        id: page.id,
        title: `${page.title} changed`,
        slug: page.slug,
        settings: { backgroundColor: '#111' },
        components: [{ type: 'text', config: {} }],
      })),
    };
    const saveBuilder = (data: typeof body) =>
      request(app.getHttpServer())
        .put(`/component/store/${store.id}/builder`)
        .auth(token, { type: 'bearer' })
        .send(data);
    await saveBuilder({
      ...body,
      pages: [{ ...body.pages[0], id: foreign.id }],
    }).expect(404);
    const save = Repository.prototype.save;
    let writes = 0;
    const failing = jest
      .spyOn(Repository.prototype, 'save')
      .mockImplementation(function (
        this: Repository<Component>,
        ...args: Parameters<typeof save>
      ) {
        if (this.target === Component && ++writes === 2)
          return Promise.reject(new Error('Synthetic second page failure'));
        return Reflect.apply(save, this, args);
      });
    try {
      await saveBuilder(body).expect(500);
    } finally {
      failing.mockRestore();
    }
    expect(
      (await config.findOneByOrFail({ store: { id: store.id } })).primaryColor,
    ).toBe('#123456');
    expect((await pages.findOneByOrFail({ id: first.id })).title).toBe(
      first.title,
    );
    expect((await pages.findOneByOrFail({ id: second.id })).title).toBe(
      second.title,
    );
    expect((await origin.findOneByOrFail({ pageId: first.id })).type).toBe(
      'hero',
    );
    await saveBuilder(body).expect(200);
    expect((await readComponents()).body).toMatchObject([{ type: 'text' }]);
    expect((await readComponents('?preview=fixture')).body).toMatchObject([
      { type: 'text' },
    ]);
    expect(
      (await config.findOneByOrFail({ store: { id: store.id } })).primaryColor,
    ).toBe('#654321');
    expect((await pages.findOneByOrFail({ id: first.id })).settings).toEqual({
      backgroundColor: '#111',
    });
    await Promise.all([
      saveBuilder(body).expect(200),
      saveBuilder(body).expect(200),
    ]);
    expect(await origin.countBy({ pageId: first.id })).toBe(1);
    expect(await origin.countBy({ pageId: second.id })).toBe(1);
    const parallel = body.pages.map((page, index) => ({
      ...page,
      components: [
        {
          type: 'text',
          config: { content: { text: `Parallel edit ${index}` } },
        },
      ],
    }));
    await Promise.all(
      parallel.map((page) =>
        saveBuilder({ ...body, pages: [page] }).expect(200),
      ),
    );
    for (const [index, page] of parallel.entries()) {
      const expected = { content: { text: `Parallel edit ${index}` } };
      expect(
        (await origin.findOneByOrFail({ pageId: page.id })).config,
      ).toEqual(expected);
      const read = await request(app.getHttpServer())
        .get(`/component/page/${page.id}`)
        .expect(200);
      expect(read.body.map((component: Component) => component.config)).toEqual(
        [expected],
      );
    }
  });

  it('rejects a stale Builder write and returns the revision of the committed write', async () => {
    const http = request(app.getHttpServer());
    const bearer = { type: 'bearer' as const };
    const root = `/component/store/${store.id}/builder`;
    const foreignToken = app
      .get(JwtService)
      .sign({ sub: foreignOwner.id, role: foreignOwner.role, pv: 0 });
    await http.get(`${root}-revision`).expect(401);
    await http.get(`${root}-revision`).auth(foreignToken, bearer).expect(403);
    const getRevision = async () => {
      const current = await http
        .get(`${root}-revision`)
        .auth(token, bearer)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(current.body.actorId).toBe(owner.id);
      return current.body.revision as string;
    };
    const initial = await getRevision();
    const created = await http
      .post('/page')
      .auth(token, bearer)
      .set('X-Builder-Revision', initial)
      .send({
        storeId: store.id,
        title: 'Versioned fixture',
        slug: 'fixture-version',
      })
      .expect(201);
    const { id, revision } = created.body;
    const payload = (text: string) => ({
      config: {},
      pages: [
        {
          id,
          title: 'Versioned fixture',
          slug: 'fixture-version',
          components: [{ type: 'TEXT', config: { content: { text } } }],
        },
      ],
    });
    const write = (base: string, value: string) =>
      http
        .put(root)
        .auth(token, bearer)
        .set('X-Builder-Revision', base)
        .send(payload(value));
    try {
      expect(revision).not.toBe(initial);
      await write(initial, 'Stale content').expect(409);
      const concurrent = await Promise.all(
        ['One editor', 'Another editor'].map((text) => write(revision, text)),
      );
      expect(concurrent.map((response) => response.status).sort()).toEqual([
        200, 409,
      ]);
      const success = concurrent.find((response) => response.status === 200)!;
      expect(success.body.revision).toBe(await getRevision());
      const saved = await http.get(`/component/page/${id}`).expect(200);
      expect(saved.body).toEqual(success.body.pages[0].components);
      await http
        .patch(`/component/${saved.body[0].id}`)
        .auth(token, bearer)
        .send({ config: { content: { text: 'Previous client' } } })
        .expect(200);
      await write(success.body.revision, 'Outdated draft').expect(409);
      expect(
        (await http.get(`/component/page/${id}`).expect(200)).body[0].config
          .content.text,
      ).toBe('Previous client');
      const beforeDelete = await getRevision();
      const deletion = await http
        .delete(`/page/${id}`)
        .auth(token, bearer)
        .set('X-Builder-Revision', beforeDelete)
        .expect(200);
      expect(deletion.body.revision).not.toBe(beforeDelete);
      await write(beforeDelete, 'Deleted page draft').expect(409);
    } finally {
      await dataSource.getRepository(Page).delete(id);
    }
  });

  it('bounds Builder nesting and preserves the last saved components on rejected input', async () => {
    const pages = dataSource.getRepository(Page);
    const page = await pages.save({
      storeId: store.id,
      title: 'Nested tree',
      slug: 'nested-tree',
    });
    const http = request(app.getHttpServer());
    const bearer = { type: 'bearer' as const };
    const child = {
      id: 'nested-text',
      type: 'TEXT',
      content: { text: 'Valid nested content' },
      styles: {},
    };
    const config = { children: [child] };
    try {
      const created = await http
        .post('/component')
        .auth(token, bearer)
        .send({ pageId: page.id, type: 'EMPTY_BOX', order: 0, config })
        .expect(201);
      const update = `/component/${created.body.id}`;
      await http
        .patch(update)
        .auth(token, bearer)
        .send({ config: { children: {} } })
        .expect(400);
      let branch: object = child;
      for (let depth = 0; depth < 33; depth++) {
        branch = {
          id: `container-${depth}`,
          type: 'EMPTY_BOX',
          children: [branch],
        };
      }
      await http
        .put(`/component/store/${store.id}/builder`)
        .auth(token, bearer)
        .send({
          config: {},
          pages: [
            {
              id: page.id,
              title: page.title,
              slug: page.slug,
              components: [
                { type: 'EMPTY_BOX', config: { children: [branch] } },
              ],
            },
          ],
        })
        .expect(400);
      const saved = await http.get(`/component/page/${page.id}`).expect(200);
      expect(saved.body.map(({ config }: Component) => config)).toEqual([
        config,
      ]);
    } finally {
      await pages.delete(page.id);
    }
  });

  it('limits marketplace feeds to their requested tenant and emits a working product URL', async () => {
    const seller = await dataSource
      .getRepository(Category)
      .save({ store, name: 'Own', slug: 'own' });
    const foreign = await dataSource
      .getRepository(Category)
      .save({ store: foreignStore, name: 'Private-filename', slug: 'foreign' });
    const products = dataSource.getRepository(Product);
    const visible = await products.save({
      storeId: store.id,
      categoryId: seller.id,
      name: 'Local & product',
      price: 1500,
      stock: 1,
    });
    await products.save({
      storeId: store.id,
      categoryId: foreign.id,
      name: 'Legacy cross-linked product',
      price: 1500,
      stock: 1,
    });
    await products.save({
      storeId: foreignStore.id,
      categoryId: foreign.id,
      name: 'Other tenant item',
      price: 1500,
      stock: 1,
    });
    for (const path of [`/store/${store.id}`, `/store/by-slug/${store.slug}`]) {
      const full = await request(app.getHttpServer()).get(path).expect(200);
      expect(full.body.products).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: visible.id })]),
      );
      const checkout = await request(app.getHttpServer())
        .get(path)
        .query({ includeProducts: 'false' })
        .expect(200);
      expect(checkout.body).toEqual({ ...full.body, products: [] });
    }
    const channels = await request(app.getHttpServer())
      .get('/marketplace/channels')
      .expect(200);
    expect(channels.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'arukereso-xml' }),
      ]),
    );
    for (const id of [store.id, store.slug]) {
      const feed = await request(app.getHttpServer())
        .get(`/marketplace/feeds/${id}/arukereso-xml`)
        .expect(200)
        .expect('Content-Type', /application\/xml/);
      expect(feed.text).toContain('Local &amp; product');
      expect(feed.text).toContain(`/shop/${store.slug}/product/${visible.id}`);
      expect(feed.text).toContain('<category>Own</category>');
      expect(feed.text).not.toContain('Other tenant item');
      expect(feed.text).not.toContain('Private-filename');
      expect(feed.text).not.toContain(owner.email);
    }
  });

  it('serializes concurrent last-unit orders and replays the successful order only once', async () => {
    const category = await dataSource
      .getRepository(Category)
      .save({ store, name: 'Stock', slug: 'stock' });
    const products = dataSource.getRepository(Product);
    const product = await products.save({
      storeId: store.id,
      categoryId: category.id,
      name: 'Last unit',
      price: 1500,
      stock: 1,
    });
    const body = {
      store_id: store.id,
      customerName: 'Test Buyer',
      customerEmail: 'buyer@example.test',
      city: 'Budapest',
      address: 'Test 1',
      phone: '01000000',
      total: 1,
      paymentMethod: 'cash',
      items: [
        {
          product_id: product.id,
          product_name: product.name,
          unit_price: 1,
          quantity: 1,
        },
      ],
    };
    const orderRequest = (key: string) =>
      request(app.getHttpServer())
        .post('/order')
        .set('Idempotency-Key', key)
        .send(body);
    for (const field of ['customerName', 'phone', 'city', 'address'] as const) {
      await request(app.getHttpServer())
        .post('/order')
        .set('Idempotency-Key', randomUUID())
        .send({ ...body, [field]: '   ' })
        .expect(400);
    }
    expect(
      await dataSource.getRepository(Order).countBy({ store_id: store.id }),
    ).toBe(0);
    const staleKey = randomUUID();
    const stale = await request(app.getHttpServer())
      .post('/order')
      .set('Idempotency-Key', staleKey)
      .send({ ...body, expectedTotal: 1400 })
      .expect(409);
    expect(stale.body).toMatchObject({
      code: 'CHECKOUT_TOTAL_CHANGED',
      prices: [{ productId: product.id, unitPrice: 1500 }],
    });
    expect((await products.findOneByOrFail({ id: product.id })).stock).toBe(1);
    expect(
      await dataSource.getRepository(Order).countBy({ store_id: store.id }),
    ).toBe(0);
    const keys = [staleKey, randomUUID()];
    const results = await Promise.all(keys.map(orderRequest));
    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    const failed = results.find((result) => result.status !== 201);
    expect(failed?.status).toBe(400);
    const win = results.findIndex((result) => result.status === 201);
    const replay = await orderRequest(keys[win]).expect(201);
    expect(replay.body.id).toBe(results[win].body.id);
    await request(app.getHttpServer())
      .post('/order')
      .set('Idempotency-Key', keys[win])
      .send({ ...body, address: 'A different delivery address' })
      .expect(409);
    const persistedItems = await dataSource
      .getRepository(OrderItem)
      .findBy({ order: { id: replay.body.id } });
    expect(persistedItems).toEqual([
      expect.objectContaining({ product_id: product.id, quantity: 1 }),
    ]);
    expect(Number(persistedItems[0].unit_price)).toBe(1500);
    expect(
      Number(
        (
          await dataSource
            .getRepository(Order)
            .findOneByOrFail({ id: replay.body.id })
        ).total,
      ),
    ).toBe(1500);
    expect((await products.findOneByOrFail({ id: product.id })).stock).toBe(0);
    expect(
      await dataSource.getRepository(Order).countBy({ store_id: store.id }),
    ).toBe(1);
  });

  async function withCheckoutModel<T>(
    run: (fixture: {
      shop: Store;
      product: Product;
      coupon: Coupon;
      checkout: (key: string, quantity: number) => HttpTest;
    }) => Promise<T>,
  ) {
    const marker = `order-model-${randomUUID()}`;
    const shops = dataSource.getRepository(Store);
    const orders = dataSource.getRepository(Order);
    const shop = await shops.save({ name: marker, slug: marker, owner });
    try {
      const category = await dataSource
        .getRepository(Category)
        .save({ store: shop, name: marker, slug: marker });
      const product = await dataSource.getRepository(Product).save({
        storeId: shop.id,
        categoryId: category.id,
        name: marker,
        price: 1500,
        stock: 5,
      });
      const coupon = await dataSource.getRepository(Coupon).save({
        storeId: shop.id,
        code: 'MODEL',
        maxUses: 2,
        discountType: 'FIXED',
        discountValue: 200,
        scope: 'ALL_PRODUCTS',
        isActive: true,
      });
      const checkout = (key: string, quantity: number) =>
        request(app.getHttpServer())
          .post('/order')
          .set('Idempotency-Key', key)
          .send({
            store_id: shop.id,
            customerName: 'Model Buyer',
            customerEmail: 'fixture@example.test',
            city: 'Budapest',
            address: 'Fixture 1',
            phone: '01000000',
            total: 1,
            paymentMethod: 'cash',
            couponCode: coupon.code,
            items: [
              {
                product_id: product.id,
                product_name: marker,
                quantity,
                unit_price: 1,
              },
            ],
          });
      return await run({ shop, product, coupon, checkout });
    } finally {
      const ids = await orders.find({
        where: { store_id: shop.id },
        select: { id: true },
      });
      if (ids.length) {
        await dataSource
          .getRepository(CheckoutAttempt)
          .delete({ orderId: In(ids.map(({ id }) => id)) });
        await orders.delete({ store_id: shop.id });
      }
      await dataSource.getRepository(Product).delete({ storeId: shop.id });
      await shops.delete(shop.id);
      await dataSource.getRepository(AuditLog).delete({ storeId: shop.id });
    }
  }

  it('matches a generated checkout, stock, price snapshot and coupon lifecycle against PostgreSQL state', async () => {
    const seed = Number(process.env.BUSINESS_TEST_SEED ?? 350614) + 3;
    const commands = fc.array(
      fc.record({
        action: fc.constantFrom('buy', 'replay', 'cancel', 'price', 'oversell'),
        quantity: fc.integer({ min: 1, max: 3 }),
        index: fc.nat(10),
      }),
      { minLength: 5, maxLength: 10 },
    );
    await fc.assert(
      fc.asyncProperty(commands, async (steps) =>
        withCheckoutModel(async ({ shop, product, coupon, checkout }) => {
          const accepted: {
            id: string;
            key: string;
            quantity: number;
            price: number;
            cancelled: boolean;
          }[] = [];
          let price = 1500;
          const orders = dataSource.getRepository(Order);
          const products = dataSource.getRepository(Product);
          const coupons = dataSource.getRepository(Coupon);
          for (const step of [
            { action: 'buy', quantity: 1, index: 0 },
            ...steps,
          ]) {
            const chosen = accepted[step.index % accepted.length];
            const used = accepted.filter((order) => !order.cancelled).length;
            const remaining =
              5 - accepted.reduce((sum, order) => sum + order.quantity, 0);
            if (step.action === 'buy' || step.action === 'oversell') {
              const key = randomUUID();
              const quantity = step.action === 'oversell' ? 6 : step.quantity;
              const possible = remaining >= quantity && used < 2;
              const response = await checkout(key, quantity).expect(
                possible ? 201 : 400,
              );
              if (possible)
                accepted.push({
                  id: response.body.id as string,
                  key,
                  quantity,
                  price,
                  cancelled: false,
                });
            } else if (step.action === 'replay') {
              const replay = await checkout(chosen.key, chosen.quantity).expect(
                201,
              );
              expect(replay.body.id).toBe(chosen.id);
            } else if (step.action === 'cancel') {
              await request(app.getHttpServer())
                .patch(`/order/${chosen.id}`)
                .query({ storeId: shop.id })
                .auth(token, { type: 'bearer' })
                .send({ status: 'CANCELLED' })
                .expect(chosen.cancelled ? 400 : 200);
              chosen.cancelled = true;
            } else {
              price += 25;
              await products.update(product.id, { price });
            }
            expect(
              (await products.findOneByOrFail({ id: product.id })).stock,
            ).toBe(
              5 - accepted.reduce((sum, order) => sum + order.quantity, 0),
            );
            expect(
              (await coupons.findOneByOrFail({ id: coupon.id })).usedCount,
            ).toBe(accepted.filter((order) => !order.cancelled).length);
            const persisted = await orders.find({
              where: { store_id: shop.id },
              relations: ['items'],
            });
            expect(persisted).toHaveLength(accepted.length);
            for (const model of accepted) {
              const actual = persisted.find((order) => order.id === model.id);
              expect(actual).toMatchObject({
                status: model.cancelled ? 'CANCELLED' : 'PROCESSING',
                paymentMethod: 'cash',
                stripePaymentIntentId: null,
                invoiceNumber: null,
                invoiceAttemptState: null,
              });
              expect(Number(actual?.total)).toBe(
                model.price * model.quantity - 200,
              );
              expect(actual?.items).toHaveLength(1);
              expect(actual?.items[0]).toMatchObject({
                product_id: product.id,
                quantity: model.quantity,
              });
              expect(Number(actual?.items[0].unit_price)).toBe(model.price);
            }
            expect(
              await dataSource
                .getRepository(ProductReservation)
                .countBy({ product: { id: product.id } }),
            ).toBe(0);
            expect(
              await dataSource.getRepository(CheckoutAttempt).countBy({
                orderId: In(accepted.map((order) => order.id)),
              }),
            ).toBe(accepted.length);
          }
        }),
      ),
      { seed, numRuns: 8 },
    );
  }, 45_000);

  it('holds parallel same-key checkouts at database locks and persists one order, stock decrement and redemption', async () => {
    await withCheckoutModel(async ({ shop, product, coupon, checkout }) => {
      const blocker = dataSource.createQueryRunner();
      try {
        await blocker.connect();
        await blocker.startTransaction();
        await blocker.manager.findOneOrFail(Product, {
          where: { id: product.id },
          lock: { mode: 'pessimistic_write' },
        });
        const [{ pid }] = await blocker.query('SELECT pg_backend_pid() AS pid');
        const key = randomUUID();
        const completed: { status: number; body: { id: string } }[] = [];
        const attempt = () =>
          checkout(key, 1).then((response) => {
            completed.push(response);
            return response;
          });
        const both = Promise.all([attempt(), attempt()]);
        void both.catch(() => undefined);
        try {
          let waiting = 0;
          const deadline = Date.now() + 4000;
          while (waiting < 2 && !completed.length && Date.now() < deadline) {
            const [{ count }] = await dataSource.query(
              `WITH RECURSIVE blocked(pid) AS (
                 SELECT $1::int
                 UNION
                 SELECT a.pid FROM pg_stat_activity a JOIN blocked ON blocked.pid = ANY(pg_blocking_pids(a.pid))
                 WHERE a.datname = current_database() AND a.wait_event_type = 'Lock'
               ) SELECT COUNT(*)::int - 1 AS count FROM blocked`,
              [pid],
            );
            waiting = count;
            if (waiting < 2)
              await new Promise((resolve) => setTimeout(resolve, 25));
          }
          expect({ waiting, completed }).toEqual({ waiting: 2, completed: [] });
        } finally {
          await blocker.rollbackTransaction();
          await both;
        }
        const responses = await both;
        expect(responses.map((response) => response.status)).toEqual([
          201, 201,
        ]);
        expect(responses[0].body.id).toBe(responses[1].body.id);
        const persisted = await dataSource
          .getRepository(Order)
          .findBy({ store_id: shop.id });
        expect(persisted).toHaveLength(1);
        expect(
          await dataSource
            .getRepository(CheckoutAttempt)
            .countBy({ orderId: persisted[0].id }),
        ).toBe(1);
        expect(
          (
            await dataSource
              .getRepository(Product)
              .findOneByOrFail({ id: product.id })
          ).stock,
        ).toBe(4);
        expect(
          (
            await dataSource
              .getRepository(Coupon)
              .findOneByOrFail({ id: coupon.id })
          ).usedCount,
        ).toBe(1);
      } finally {
        if (blocker.isTransactionActive) await blocker.rollbackTransaction();
        await blocker.release();
      }
    });
  }, 20_000);

  async function whileProductLocked<T>(
    productId: string,
    run: () => Promise<T>,
  ): Promise<T> {
    const blocker = dataSource.createQueryRunner();
    await blocker.connect();
    try {
      await blocker.startTransaction();
      await blocker.manager.findOneOrFail(Product, {
        where: { id: productId },
        lock: { mode: 'pessimistic_write' },
      });
      const [{ pid }] = await blocker.query('SELECT pg_backend_pid() AS pid');
      const pending = run();
      void pending.catch(() => undefined);
      try {
        let waiting = 0;
        const deadline = Date.now() + 4000;
        while (waiting < 2 && Date.now() < deadline) {
          const [{ count }] = await dataSource.query(
            `WITH RECURSIVE blocked(pid) AS (
               SELECT $1::int
               UNION
               SELECT a.pid FROM pg_stat_activity a
                 JOIN blocked ON blocked.pid = ANY(pg_blocking_pids(a.pid))
               WHERE a.datname = current_database() AND a.wait_event_type = 'Lock'
             ) SELECT COUNT(*)::int - 1 AS count FROM blocked`,
            [pid],
          );
          waiting = count;
          if (waiting < 2)
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        expect(waiting).toBe(2);
      } finally {
        await blocker.rollbackTransaction();
        await pending;
      }
      return await pending;
    } finally {
      if (blocker.isTransactionActive) await blocker.rollbackTransaction();
      await blocker.release();
    }
  }

  it('serializes competing price updates and records both price transitions', async () => {
    await withCheckoutModel(async ({ shop, product }) => {
      const http = request(app.getHttpServer());
      const updatePrice = (price: number) =>
        http
          .patch(`/product/${product.id}`)
          .query({ storeId: shop.id })
          .auth(token, { type: 'bearer' })
          .send({ price })
          .expect(200);
      const responses = await whileProductLocked(product.id, () =>
        Promise.all([updatePrice(1600), updatePrice(1700)]),
      );
      expect(responses.map(({ body }) => Number(body.price))).toEqual([
        1600, 1700,
      ]);
      const audits = await dataSource.getRepository(AuditLog).findBy({
        entityId: product.id,
        action: 'PRODUCT_UPDATED',
      });
      const priceChanges = audits.map(({ metadata }) => ({
        before: Number(metadata.changes.price.before),
        after: Number(metadata.changes.price.after),
      }));
      expect(priceChanges).toHaveLength(2);
      const first = priceChanges.find(({ before }) => before === 1500);
      expect(first?.after).toBeDefined();
      const last = priceChanges.find(({ before }) => before === first?.after);
      expect([first?.after, last?.after].sort()).toEqual([1600, 1700]);
      const saved = await dataSource.getRepository(Product).findOneByOrFail({
        id: product.id,
      });
      expect(Number(saved.price)).toBe(last?.after);
      expect(saved.stock).toBe(5);
    });
  }, 15_000);

  it('preserves disjoint price, category and stock updates to a single product', async () => {
    await withCheckoutModel(async ({ shop, product }) => {
      const http = request(app.getHttpServer());
      const categoryName = `New ${randomUUID()}`;
      const patch = (body: {
        price?: number;
        categoryName?: string;
        stock?: number;
        expectedStock?: number;
      }) =>
        http
          .patch(`/product/${product.id}`)
          .query({ storeId: shop.id })
          .auth(token, { type: 'bearer' })
          .send(body)
          .expect(200);
      await whileProductLocked(product.id, () =>
        Promise.all([
          patch({ price: 1800, categoryName }),
          patch({ stock: 7, expectedStock: 5 }),
        ]),
      );
      const saved = await dataSource.getRepository(Product).findOneOrFail({
        where: { id: product.id },
        relations: { category: true },
      });
      expect(Number(saved.price)).toBe(1800);
      expect(saved.stock).toBe(7);
      expect(saved.category).toMatchObject({ name: categoryName });
      const audits = await dataSource.getRepository(AuditLog).findBy({
        entityId: product.id,
        action: 'PRODUCT_UPDATED',
      });
      expect(audits).toHaveLength(2);
      expect(
        audits.map(({ metadata }) => Object.keys(metadata.changes).sort()),
      ).toEqual(expect.arrayContaining([['categoryName', 'price'], ['stock']]));
    });
  }, 15_000);

  it('keeps the checkout price snapshot authoritative during a concurrent price update', async () => {
    await withCheckoutModel(async ({ shop, product, checkout }) => {
      const http = request(app.getHttpServer());
      const [response] = await whileProductLocked(product.id, () =>
        Promise.all([
          checkout(randomUUID(), 1).expect(201),
          http
            .patch(`/product/${product.id}`)
            .query({ storeId: shop.id })
            .auth(token, { type: 'bearer' })
            .send({ price: 1800 })
            .expect(200),
        ]),
      );
      const order = await dataSource.getRepository(Order).findOneOrFail({
        where: { id: response.body.id },
        relations: { items: true },
      });
      expect(order.items).toHaveLength(1);
      expect(order.items[0]).toMatchObject({
        product_id: product.id,
        quantity: 1,
      });
      const orderPrice = Number(order.items[0].unit_price);
      expect([1500, 1800]).toContain(orderPrice);
      expect(Number(order.total)).toBe(orderPrice - 200);
      const saved = await dataSource.getRepository(Product).findOneByOrFail({
        id: product.id,
      });
      expect(Number(saved.price)).toBe(1800);
      expect(saved.stock).toBe(4);
    });
  }, 15_000);

  it('leaves either a complete historical cash order or no order when the product is deleted concurrently', async () => {
    await withCheckoutModel(async ({ shop, product, coupon, checkout }) => {
      const http = request(app.getHttpServer());
      const [response] = await whileProductLocked(product.id, () =>
        Promise.all([
          checkout(randomUUID(), 1).then((result) => result),
          http
            .delete(`/product/${product.id}`)
            .query({ storeId: shop.id })
            .auth(token, { type: 'bearer' })
            .expect(200),
        ]),
      );
      expect([201, 404]).toContain(response.status);
      const orders = await dataSource.getRepository(Order).find({
        where: { store_id: shop.id },
        relations: { items: true },
      });
      expect(orders).toHaveLength(response.status === 201 ? 1 : 0);
      if (response.status === 201) {
        expect(orders[0].items).toHaveLength(1);
        expect(orders[0].items[0]).toMatchObject({
          product_id: null,
          product_name: product.name,
          quantity: 1,
        });
        expect(Number(orders[0].items[0].unit_price)).toBe(1500);
        expect(Number(orders[0].total)).toBe(1300);
      }
      const savedCoupon = await dataSource
        .getRepository(Coupon)
        .findOneByOrFail({
          id: coupon.id,
        });
      expect(savedCoupon.usedCount).toBe(orders.length);
      expect(
        await dataSource.getRepository(Product).existsBy({ id: product.id }),
      ).toBe(false);
      expect(
        await dataSource.getRepository(AuditLog).countBy({
          entityId: product.id,
          action: 'PRODUCT_DELETED',
        }),
      ).toBe(1);
    });
  }, 15_000);

  it('rejects a pending product write when membership is revoked before the permission read', async () => {
    await withCheckoutModel(async ({ shop, product }) => {
      const http = request(app.getHttpServer());
      const users = dataSource.getRepository(User);
      const roles = dataSource.getRepository(StoreRole);
      const members = dataSource.getRepository(StoreMember);
      const staff = await users.save({
        email: `product-revocation-${randomUUID()}@example.test`,
        role: Role.USER,
        password: 'synthetic-only',
      });
      const role = await roles.save({
        store: shop,
        name: 'Temporary product editor',
        canManageProducts: true,
      });
      const member = await members.save({ store: shop, role, user: staff });
      const staffToken = signFixtureSession(app.get(JwtService), staff);
      const patch = () =>
        http
          .patch(`/product/${product.id}`)
          .query({ storeId: shop.id })
          .auth(staffToken, { type: 'bearer' })
          .send({ price: 1800 });
      await http
        .get(`/product/manage/store/${shop.id}/${product.id}`)
        .auth(staffToken, { type: 'bearer' })
        .expect(200);

      let reached!: () => void;
      const atPermission = new Promise<void>((resolve) => {
        reached = resolve;
      });
      let resume!: () => void;
      const resumePermission = new Promise<void>((resolve) => {
        resume = resolve;
      });
      const access = app.get(StoreAccessService);
      const checkAccess = access.validateStoreAccess.bind(access);
      const permit = jest
        .spyOn(access, 'validateStoreAccess')
        .mockImplementation(async (...args) => {
          if (
            args[0] === shop.id &&
            args[1]?.userId === staff.id &&
            args[2] === 'canManageProducts'
          ) {
            reached();
            await resumePermission;
          }
          return checkAccess(...args);
        });
      const service = jest.spyOn(app.get(ProductService), 'update');
      const pending = patch().then((response) => response);
      try {
        await Promise.race([
          atPermission,
          pending.then(() => {
            throw new Error('Pending write did not reach the permission gate');
          }),
        ]);
        await http
          .delete(`/store-team/store/${shop.id}/members/${member.id}`)
          .auth(token, { type: 'bearer' })
          .expect(200);
        expect(await members.existsBy({ id: member.id })).toBe(false);
        resume();
        expect((await pending).status).toBe(403);
        expect(service).not.toHaveBeenCalled();
        const saved = await dataSource
          .getRepository(Product)
          .findOneByOrFail({ id: product.id });
        expect(Number(saved.price)).toBe(1500);
        expect(
          await dataSource.getRepository(AuditLog).countBy({
            entityId: product.id,
            action: 'PRODUCT_UPDATED',
          }),
        ).toBe(0);
      } finally {
        resume();
        await pending.catch(() => undefined);
        permit.mockRestore();
        service.mockRestore();
        await members.delete(member.id);
        await roles.delete(role.id);
        await users.delete(staff.id);
      }
    });
  }, 15_000);

  it.each(['role', 'member'] as const)(
    'checks the current product-write grant after acquiring the product lock (%s removed)',
    async (revocation) => {
      await withCheckoutModel(async ({ shop, product }) => {
        const http = request(app.getHttpServer());
        const users = dataSource.getRepository(User);
        const roles = dataSource.getRepository(StoreRole);
        const members = dataSource.getRepository(StoreMember);
        const audit = dataSource.getRepository(AuditLog);
        const editor = await users.save({
          email: `product-editor-${randomUUID()}@example.test`,
          role: Role.USER,
          password: 'synthetic-only',
        });
        const role = await roles.save({
          store: shop,
          name: 'Editor',
          canManageProducts: true,
        });
        const member = await members.save({ store: shop, role, user: editor });
        const edit = (price: number) =>
          http
            .patch(`/product/${product.id}`)
            .query({ storeId: shop.id })
            .auth(signFixtureSession(app.get(JwtService), editor), {
              type: 'bearer',
            })
            .send({ price });
        const blocker = dataSource.createQueryRunner();
        let pending: Promise<{ status: number }> | undefined;
        try {
          await edit(1550).expect(200);
          await blocker.connect();
          await blocker.startTransaction();
          await blocker.manager.findOneOrFail(Product, {
            where: { id: product.id },
            lock: { mode: 'pessimistic_write' },
          });
          const [{ pid }] = await blocker.query(
            'SELECT pg_backend_pid() AS pid',
          );
          pending = edit(1800).then((response) => response);
          void pending.catch(() => undefined);
          const deadline = Date.now() + 4000;
          let waiting = false;
          while (!waiting && Date.now() < deadline) {
            const [state] = await dataSource.query(
              `SELECT EXISTS (
                 SELECT 1 FROM pg_stat_activity AS activity
                 WHERE activity.datname = current_database()
                   AND $1 = ANY(pg_blocking_pids(activity.pid))
               ) AS waiting`,
              [pid],
            );
            waiting = state.waiting;
            if (!waiting)
              await new Promise((resolve) => setTimeout(resolve, 25));
          }
          expect(waiting).toBe(true);
          const removed =
            revocation === 'role' ? `roles/${role.id}` : `members/${member.id}`;
          await http
            .delete(`/store-team/store/${shop.id}/${removed}`)
            .auth(token, { type: 'bearer' })
            .expect(200);
          await blocker.rollbackTransaction();
          expect((await pending).status).toBe(403);
          const saved = await dataSource
            .getRepository(Product)
            .findOneByOrFail({ id: product.id });
          expect(Number(saved.price)).toBe(1550);
          expect(saved.stock).toBe(5);
          expect(
            await audit.countBy({
              storeId: shop.id,
              entityId: product.id,
              action: 'PRODUCT_UPDATED',
            }),
          ).toBe(1);
        } finally {
          if (blocker.isTransactionActive) await blocker.rollbackTransaction();
          await pending?.catch(() => undefined);
          await blocker.release();
          await members.delete(member.id);
          await roles.delete(role.id);
          await users.delete(editor.id);
        }
      });
    },
    15_000,
  );

  it('recovers independent audit events while a competing worker holds a claimed row', async () => {
    const ids = [randomUUID(), randomUUID()];
    const insert = `
      INSERT INTO audit_pending (id, action, "entityType", metadata)
      VALUES ($1, 'TEST_RECOVERY', 'order', '{}'::jsonb)
    `;
    const runner = dataSource.createQueryRunner();
    try {
      for (const id of ids) await dataSource.query(insert, [id]);
      await runner.connect();
      await runner.startTransaction();
      await runner.query(deliverPending, [ids[0]]);
      // The first worker still owns the transaction. A second worker may
      // process another event, while a repeated claim of this row skips it.
      await dataSource.query(deliverPending, [ids[0]]);
      await dataSource.query(deliverPending, [ids[1]]);
      expect(
        await dataSource.getRepository(AuditLog).countBy({ id: In(ids) }),
      ).toBe(1);
      await runner.rollbackTransaction();
      // A rollback leaves the claimed event recoverable and a re-run is idempotent.
      await dataSource.query(deliverPending, [ids[0]]);
      await dataSource.query(deliverPending, [ids[0]]);
      await dataSource.query(deliverPending, [ids[1]]);
      const saved = await dataSource
        .getRepository(AuditLog)
        .findBy({ id: In(ids) });
      expect(saved.map((event) => event.id).sort()).toEqual([...ids].sort());
      const pending: unknown = await dataSource.query(
        'SELECT id FROM audit_pending WHERE id = ANY($1::uuid[])',
        [ids],
      );
      expect(pending).toEqual([]);
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
      await dataSource.query(
        'DELETE FROM audit_pending WHERE id = ANY($1::uuid[])',
        [ids],
      );
      await dataSource.getRepository(AuditLog).delete({ id: In(ids) });
    }
  });

  it('allows only one concurrent redemption of a one-use coupon', async () => {
    const category = await dataSource
      .getRepository(Category)
      .save({ store, name: 'Coupon', slug: 'coupon' });
    const products = dataSource.getRepository(Product);
    const product = await products.save({
      storeId: store.id,
      categoryId: category.id,
      name: 'Coupon item',
      price: 1500,
      stock: 2,
    });
    const coupons = dataSource.getRepository(Coupon);
    const coupon = await coupons.save({
      storeId: store.id,
      code: 'ONEUSE',
      maxUses: 1,
      discountType: 'PERCENTAGE',
      discountValue: 10,
      scope: 'ALL_PRODUCTS',
      isActive: true,
    });
    const body = {
      store_id: store.id,
      customerName: 'Test Buyer',
      customerEmail: 'buyer@example.test',
      city: 'Budapest',
      address: 'Test 1',
      phone: '01000000',
      total: 1500,
      paymentMethod: 'cash',
      couponCode: coupon.code,
      items: [
        {
          product_id: product.id,
          product_name: product.name,
          unit_price: 1500,
          quantity: 1,
        },
      ],
    };
    const results = await Promise.all(
      [1, 2].map(() =>
        request(app.getHttpServer())
          .post('/order')
          .set('Idempotency-Key', randomUUID())
          .send(body),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([201, 400]);
    expect((await coupons.findOneByOrFail({ id: coupon.id })).usedCount).toBe(
      1,
    );
    expect((await products.findOneByOrFail({ id: product.id })).stock).toBe(1);
  });

  it('settles signed Stripe success once and ignores later failed and cancelled events', async () => {
    const category = await dataSource
      .getRepository(Category)
      .save({ store, name: 'Webhook', slug: 'webhook' });
    const products = dataSource.getRepository(Product);
    const product = await products.save({
      storeId: store.id,
      categoryId: category.id,
      name: 'Reserved item',
      price: 1500,
      stock: 2,
    });
    const orders = dataSource.getRepository(Order);
    const order = await orders.save({
      store_id: store.id,
      paymentMethod: 'card',
      status: 'PENDING',
      total: 1500,
      stripePaymentIntentId: 'pi_phase3_fixture',
    });
    await dataSource.getRepository(OrderItem).save({
      order_id: order.id,
      product_id: product.id,
      product_name: product.name,
      quantity: 1,
      unit_price: 1500,
    });
    const reservations = dataSource.getRepository(ProductReservation);
    await reservations.save({
      product,
      session_id: order.id,
      quantity: 1,
      expires_at: new Date(Date.now() + 300_000),
    });
    const secret = randomUUID();
    const previousSecret = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    const invoice = jest
      .spyOn(app.get(InvoiceService), 'processInvoicingForOrder')
      .mockResolvedValue(null);
    const event = (type: string, status: string, amountReceived: number) => {
      const payload = JSON.stringify({
        id: `evt_${randomUUID()}`,
        type,
        data: {
          object: {
            id: order.stripePaymentIntentId,
            object: 'payment_intent',
            amount: 150000,
            amount_received: amountReceived,
            currency: 'huf',
            status,
            metadata: { order_id: order.id, session_id: order.id },
          },
        },
      });
      const signature = Stripe.webhooks.generateTestHeaderString({
        payload,
        secret,
      });
      return () =>
        request(app.getHttpServer())
          .post('/webhook-events/payment/stripe')
          .set('Content-Type', 'application/json')
          .set('Stripe-Signature', signature)
          .send(payload)
          .expect(201);
    };
    try {
      const failed = event(
        'payment_intent.payment_failed',
        'requires_payment_method',
        0,
      );
      await failed();
      expect(await reservations.countBy({ session_id: order.id })).toBe(1);
      expect((await orders.findOneByOrFail({ id: order.id })).status).toBe(
        'PENDING',
      );
      expect((await products.findOneByOrFail({ id: product.id })).stock).toBe(
        2,
      );
      expect(invoice).not.toHaveBeenCalled();
      const success = event('payment_intent.succeeded', 'succeeded', 150000);
      await Promise.all([success(), success()]);
      await failed();
      await event('payment_intent.canceled', 'canceled', 0)();
      expect((await orders.findOneByOrFail({ id: order.id })).status).toBe(
        'PROCESSING',
      );
      expect((await products.findOneByOrFail({ id: product.id })).stock).toBe(
        1,
      );
      expect(await reservations.countBy({ session_id: order.id })).toBe(0);
      expect(invoice).toHaveBeenCalledTimes(1);
      const lateEvents = fc.array(
        fc.constantFrom('failed', 'canceled', 'succeeded'),
        { minLength: 1, maxLength: 4 },
      );
      await fc.assert(
        fc.asyncProperty(lateEvents, async (events) => {
          for (const status of events) {
            if (status === 'failed') {
              await event(
                'payment_intent.payment_failed',
                'requires_payment_method',
                0,
              )();
            } else {
              await event(
                `payment_intent.${status}`,
                status,
                status === 'succeeded' ? 150000 : 0,
              )();
            }
          }
          // Completion is absorbing even when the provider uses new event IDs.
          expect((await orders.findOneByOrFail({ id: order.id })).status).toBe(
            'PROCESSING',
          );
          expect(
            (await products.findOneByOrFail({ id: product.id })).stock,
          ).toBe(1);
          expect(await reservations.countBy({ session_id: order.id })).toBe(0);
          expect(invoice).toHaveBeenCalledTimes(1);
        }),
        {
          seed: Number(process.env.BUSINESS_TEST_SEED ?? 350614) + 7,
          numRuns: 12,
        },
      );
      await request(app.getHttpServer())
        .get(`/order/${order.id}/invoice-status`)
        .auth(token, { type: 'bearer' })
        .expect(200);
    } finally {
      invoice.mockRestore();
      if (previousSecret === undefined)
        delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = previousSecret;
    }
  });

  it('authenticates logistics events and settles a delivery only once for its tenant', async () => {
    const http = request(app.getHttpServer());
    const orders = dataSource.getRepository(Order);
    const events = dataSource.getRepository(WebhookEvent);
    const notices = dataSource.getRepository(Notification);
    const [local, foreign] = await orders.save(
      [store, foreignStore].map((shop) => ({
        store_id: shop.id,
        user_id: shop.owner.id,
        paymentMethod: 'cash',
        status: 'PROCESSING',
        total: 500,
      })),
    );
    const path = '/webhook-events/logistics';
    const localKey = randomBytes(32);
    const foreignKey = randomBytes(32);
    const previous = process.env.LOGISTICS_WEBHOOK_SECRETS;
    process.env.LOGISTICS_WEBHOOK_SECRETS = JSON.stringify({
      [store.id]: localKey.toString('hex'),
      [foreignStore.id]: foreignKey.toString('hex'),
    });
    const invoice = jest
      .spyOn(app.get(InvoiceService), 'processInvoicingForOrder')
      .mockResolvedValue(null);
    const send = (body: object, signedBy: Buffer = localKey) => {
      const json = JSON.stringify(body);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac('sha256', signedBy)
        .update(`logistics:v1\n${store.id}\n${timestamp}\n`)
        .update(json)
        .digest('hex');
      return http
        .post(path)
        .set('Content-Type', 'application/json')
        .set('x-logistics-store-id', store.id)
        .set('x-logistics-timestamp', timestamp)
        .set('x-logistics-signature', signature)
        .send(json);
    };
    try {
      await http
        .post(path)
        .send({ order_id: local.id, status: 'SHIPPED' })
        .expect(401);
      await send({ order_id: local.id, status: 'SHIPPED' }, foreignKey).expect(
        401,
      );
      await send({ order_id: foreign.id, status: 'SHIPPED' }).expect(404);
      await send({ order_id: local.id, status: 'DELIVERED' }).expect(400);
      expect(
        await events.countBy({ order_id: In([local.id, foreign.id]) }),
      ).toBe(0);
      await send({ order_id: local.id, status: 'SHIPPED' }).expect(201);
      const delivery = {
        order_id: local.id,
        status: 'DELIVERED',
        payment_method: 'cash',
        payment_collected: true,
      };
      const results = await Promise.all([
        send(delivery).expect(201),
        send(delivery).expect(201),
      ]);
      expect(results[0].body.payload).toEqual({
        order_id: local.id,
        status: 'DELIVERED',
        payment_method: 'cash',
        payment_collected: true,
      });
      await send({ order_id: local.id, status: 'SHIPPED' }).expect(201);
      expect((await orders.findOneByOrFail({ id: local.id })).status).toBe(
        'DELIVERED',
      );
      expect((await orders.findOneByOrFail({ id: foreign.id })).status).toBe(
        'PROCESSING',
      );
      expect(invoice).toHaveBeenCalledTimes(1);
    } finally {
      invoice.mockRestore();
      if (previous === undefined) delete process.env.LOGISTICS_WEBHOOK_SECRETS;
      else process.env.LOGISTICS_WEBHOOK_SECRETS = previous;
      await events.delete({ order_id: In([local.id, foreign.id]) });
      await notices.delete({
        store_id: store.id,
        message: In([
          `🚚 A(z) ${local.id.substring(0, 8)}... rendelésedet átadtuk a futárszolgálatnak.`,
          `✅ A(z) ${local.id.substring(0, 8)}... rendelésedet sikeresen kézbesítettük.`,
        ]),
      });
      await orders.delete([local.id, foreign.id]);
    }
  });

  it('binds a verified Stripe callback to its original installation and consumes the state', async () => {
    const http = request(app.getHttpServer());
    const plugins = dataSource.getRepository(Plugin);
    const installs = dataSource.getRepository(InstalledPlugin);
    const attempts = dataSource.getRepository(StripeConnectAttempt);
    const plugin = await plugins.save({
      identifier: 'stripe-payment',
      name: 'Synthetic Stripe onboarding',
      sdk_version: '1',
      version: '1',
      category: 'payment',
    });
    const installation = await installs.save({
      store_id: store.id,
      plugin_id: plugin.id,
      enabled: true,
      config: {},
    });
    const secret = randomBytes(32).toString('hex');
    const attempt = await attempts.save({
      storeId: store.id,
      actorId: owner.id,
      installationId: installation.id,
      attemptId: randomUUID(),
      accountId: 'acct_LocalFixture',
      stateHash: createHash('sha256').update(secret).digest('hex'),
      expiresAt: new Date(Date.now() + 120_000),
    });
    const controller = app.get(StripeController) as unknown as {
      stripe: {
        accounts: { retrieve: (accountId: string) => Promise<unknown> };
      };
    };
    const retrieve = jest
      .spyOn(controller.stripe.accounts, 'retrieve')
      .mockResolvedValue({
        id: attempt.accountId,
        type: 'standard',
        details_submitted: true,
        payouts_enabled: true,
        capabilities: { transfers: 'active' },
        metadata: {
          platform_store_id: store.id,
          platform_connect_attempt: attempt.attemptId,
        },
      });
    const path = '/stripe/callback';
    try {
      await http.get(path).expect(400);
      await http
        .get(path)
        .query({ state: randomBytes(32).toString('hex') })
        .expect(400);
      expect(retrieve).not.toHaveBeenCalled();
      const response = await http
        .get(path)
        .query({ state: secret })
        .expect(302);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.headers.location).toBe(
        `${new URL(process.env.FRONTEND_URL!).origin}/stores/${store.id}/plugins?stripe=success`,
      );
      expect(
        readPluginConfig(
          await installs.findOneByOrFail({ id: installation.id }),
        ),
      ).toMatchObject({ destinationAccountId: attempt.accountId });
      await http.get(path).query({ state: secret }).expect(400);
      expect(retrieve).toHaveBeenCalledTimes(1);
    } finally {
      retrieve.mockRestore();
      await attempts.delete({ storeId: store.id });
      await installs.delete(installation.id);
      await plugins.delete(plugin.id);
    }
  });

  it('matches the original platform aggregates with a larger synthetic dataset', async () => {
    const users = dataSource.getRepository(User);
    const stores = dataSource.getRepository(Store);
    const orders = dataSource.getRepository(Order);
    const prefix = `analytics-${randomUUID()}`;
    try {
      const inserted = await users.insert(
        Array.from({ length: 1200 }, (_, index) => ({
          email: `${prefix}-${index}@example.test`,
          password: 'unused-fixture',
          createdAt: new Date(2021 + (index % 5), 4, 1 + (index % 10), 12),
        })),
      );
      expect(inserted.identifiers).toHaveLength(1200);
      const [userRows, storeRows, orderRows] = await Promise.all([
        users.find(),
        stores.find(),
        orders.find(),
      ]);
      const key = (date: Date) =>
        `${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
      const days = Array.from(
        new Set([...userRows, ...storeRows].map((row) => key(row.createdAt))),
      ).sort();
      let userCount = 0;
      let storeCount = 0;
      const growth = days.map((date) => {
        userCount += userRows.filter(
          (row) => key(row.createdAt) === date,
        ).length;
        storeCount += storeRows.filter(
          (row) => key(row.createdAt) === date,
        ).length;
        return { date, users: userCount, stores: storeCount };
      });
      const analytics = await app.get(AnalyticsService).getPlatformAnalytics();
      expect(analytics.platformGrowth).toEqual(growth);
      const chronological = await app
        .get(AnalyticsService)
        .getPlatformAnalytics(true);
      const fullDays = [
        ...new Set(
          [...userRows, ...storeRows].map((row) =>
            row.createdAt.toISOString().slice(0, 10),
          ),
        ),
      ].sort();
      expect(chronological.platformGrowth.map((row) => row.date)).toEqual(
        fullDays,
      );
      expect(chronological.platformGrowth.at(-1)).toMatchObject({
        users: userRows.length,
        stores: storeRows.length,
      });

      const revenue = orderRows
        .filter((order) => order.status !== 'CANCELLED')
        .reduce((total, order) => total + Number(order.total), 0);
      expect(
        analytics.globalStats.map((stat) => stat.value).slice(0, 3),
      ).toEqual([
        `${storeRows.length} db`,
        `${userRows.length} fő`,
        `${revenue.toLocaleString('hu-HU')} Ft`,
      ]);
    } finally {
      await users
        .createQueryBuilder()
        .delete()
        .where('email LIKE :prefix', { prefix: `${prefix}-%` })
        .execute();
    }
  });

  it('preserves store sales metrics and excludes orders belonging to another store', async () => {
    const orders = dataSource.getRepository(Order);
    const ids = (await dataSource.query(
      `INSERT INTO orders (store_id, total, status, created_at)
       SELECT $1, i % 100, (CASE i % 4 WHEN 0 THEN 'CANCELLED' WHEN 1 THEN 'PENDING'
         WHEN 2 THEN 'PROCESSING' ELSE 'DELIVERED' END)::orders_status_enum,
         TIMESTAMP '2025-01-01 12:00:00' + (i % 30) * INTERVAL '1 day'
       FROM generate_series(1, 5000) i RETURNING id`,
      [store.id],
    )) as { id: string }[];
    await dataSource.query(
      `INSERT INTO order_items (order_id, product_name, quantity, unit_price)
       SELECT id, 'Synthetic deleted product', quantity, 10
       FROM unnest($1::uuid[]) AS rows(id) CROSS JOIN generate_series(1, 3) as quantity`,
      [ids.map((row) => row.id)],
    );
    await orders.insert({
      store_id: foreignStore.id,
      total: 999999,
      status: 'PROCESSING',
    });
    const indexes = await dataSource.query(
      'SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname = ANY($1)',
      [
        [
          'IDX_orders_store_id',
          'IDX_order_items_order_id',
          'IDX_products_store_id',
        ],
      ],
    );
    expect(indexes).toHaveLength(3);
    const start = performance.now();
    const original = await orders.find({
      where: { store_id: store.id },
      relations: ['items', 'items.product', 'items.product.category'],
    });
    const originalMs = performance.now() - start;
    const eligible = original.filter((row) => row.status !== 'CANCELLED');
    const dates = new Map<string, number>();
    const categories = new Map<string, number>();
    for (const order of eligible) {
      const date = order.created_at;
      const key = `${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
      dates.set(key, (dates.get(key) ?? 0) + Number(order.total));
      for (const item of order.items) {
        const name = item.product?.category?.name || 'Általános';
        categories.set(name, (categories.get(name) ?? 0) + item.quantity);
      }
    }
    const path = `/analytics/store/${store.id}`;
    const optimizedStart = performance.now();
    const computed = await app
      .get(AnalyticsService)
      .getStoreAnalytics(store.id, { userId: owner.id, role: owner.role });
    const optimizedMs = performance.now() - optimizedStart;
    expect(computed.salesData).toEqual(
      [...dates].sort().map(([date, sales]) => ({ date, sales })),
    );
    expect(computed.categoryData).toEqual(
      [...categories]
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .map(([name, count]) => ({ name, count })),
    );
    expect(computed.stats.map((stat) => stat.value)).toEqual([
      `${eligible.reduce((sum, order) => sum + Number(order.total), 0).toLocaleString('hu-HU')} Ft`,
      `${original.filter((order) => ['PENDING', 'PROCESSING'].includes(order.status)).length} db`,
      `${await dataSource.getRepository(Product).countBy({ storeId: store.id })} db`,
      `${original.length} db`,
    ]);
    await request(app.getHttpServer())
      .get(path)
      .auth(token, { type: 'bearer' })
      .expect(200)
      .expect(computed);
    await request(app.getHttpServer())
      .get(`/analytics/store/${foreignStore.id}`)
      .auth(token, { type: 'bearer' })
      .expect(403);
    console.info(
      `Analytics 5000 orders / 15000 items: hydration ${originalMs.toFixed(1)} ms; aggregates ${optimizedMs.toFixed(1)} ms`,
    );
  });

  it('keeps UTC daily sales distinct across years and preserves the legacy calendar', async () => {
    const orders = dataSource.getRepository(Order);
    const shops = dataSource.getRepository(Store);
    const key = randomUUID();
    const calendarShop = await shops.save({ name: key, slug: key, owner });
    const dated = [
      ['2023-02-28T23:59:59Z', 11, 'PROCESSING'],
      ['2024-02-28T00:00:00Z', 13, 'PENDING'],
      ['2024-02-29T12:00:00Z', 17, 'DELIVERED'],
      ['2024-03-31T22:30:00Z', 7, 'DELIVERED'],
      ['2024-12-31T23:59:59Z', 19, 'PROCESSING'],
      ['2025-01-01T00:00:00Z', 23, 'PROCESSING'],
      ['2025-01-02T00:00:00Z', 99, 'CANCELLED'],
    ] as const;
    const fixture = await orders.save(
      dated.map(([date, total, status]) => ({
        store_id: calendarShop.id,
        created_at: new Date(date),
        total,
        status,
      })),
    );
    const other = await orders.save({
      store_id: foreignStore.id,
      created_at: new Date(dated[0][0]),
      total: 999,
      status: 'PROCESSING',
    });
    const http = request(app.getHttpServer());
    const path = `/analytics/store/${calendarShop.id}`;
    try {
      const current = await http
        .get(path)
        .query({ calendar: 'iso' })
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(current.body.salesData).toEqual(
        dated
          .slice(0, -1)
          .map(([date, sales]) => ({ date: date.slice(0, 10), sales })),
      );
      expect(
        current.body.stats.map((row: { value: string }) => row.value),
      ).toEqual(['90 Ft', '4 db', '0 db', '7 db']);
      const legacy = await http
        .get(path)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(legacy.body.salesData).toContainEqual({
        date: '02.28',
        sales: 24,
      });
      const missing = await http
        .get(`/analytics/store/${foreignStore.id}`)
        .query({ calendar: 'iso' })
        .auth(token, { type: 'bearer' })
        .expect(403);
      expect(missing.body).not.toHaveProperty('salesData');
    } finally {
      await orders.delete([...fixture.map((order) => order.id), other.id]);
      await shops.delete(calendarShop.id);
    }
  });

  it('revokes old JWTs permanently when a role changes and when the account is deleted', async () => {
    const users = dataSource.getRepository(User);
    const account = await users.save({
      email: `role-${randomUUID()}@example.test`,
      password: await bcrypt.hash(password, 4),
      role: Role.USER,
    });
    const login = async () =>
      (
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: account.email, password })
          .expect(201)
      ).body.access_token as string;
    const ownProfile = (jwt: string) =>
      request(app.getHttpServer())
        .get(`/user/${account.id}`)
        .auth(jwt, { type: 'bearer' });
    try {
      const original = await login();
      await ownProfile(original).expect(200);
      const service = app.get(UserService);
      await service.updateByAdmin(account.id, undefined, Role.STORE_OWNER);
      await ownProfile(original).expect(401);
      await service.updateByAdmin(account.id, undefined, Role.USER);
      await ownProfile(original).expect(401);
      const fresh = await login();
      await ownProfile(fresh).expect(200);
      await users.delete(account.id);
      await ownProfile(fresh).expect(401);
    } finally {
      await dataSource
        .getRepository(LoginAuditLog)
        .delete({ attemptedEmail: account.email });
      await users.delete(account.id);
    }
  });

  it('revokes only the signed-out access token and rejects expired sessions', async () => {
    const http = request(app.getHttpServer());
    const bearer = { type: 'bearer' as const };
    const jwt = app.get(JwtService);
    const session = () =>
      http
        .post('/auth/login')
        .send({ email: owner.email, password })
        .expect(201);
    const first = await session();
    const second = await session();
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body.access_token).not.toBe(second.body.access_token);
    const expiredToken = jwt.sign(
      { sub: owner.id, role: owner.role, pv: 0 },
      { expiresIn: -1 },
    );
    const issuedAt = Math.floor(Date.now() / 1000);
    const legacyToken = jwt.sign({
      sub: owner.id,
      role: owner.role,
      pv: 0,
      iat: issuedAt,
    });
    const independentToken = signFixtureSession(jwt, owner, issuedAt);
    expect(independentToken).not.toBe(legacyToken);
    await http.get('/store/my-stores').auth(expiredToken, bearer).expect(401);
    await http.get('/store/my-stores').auth(legacyToken, bearer).expect(200);
    await http.post('/auth/logout').expect(401);
    const [expired, live] = [
      randomBytes(32).toString('hex'),
      randomBytes(32).toString('hex'),
    ];
    await dataSource.query(
      `INSERT INTO revoked_access_tokens (token_hash, expires_at) VALUES
      ($1, CURRENT_TIMESTAMP - interval '1 minute'), ($2, CURRENT_TIMESTAMP + interval '1 minute')`,
      [expired, live],
    );
    try {
      const logout = await http
        .post('/auth/logout')
        .auth(first.body.access_token, bearer)
        .expect(204);
      expect(logout.headers['cache-control']).toBe('no-store');
      expect(
        await dataSource.query(
          'SELECT token_hash FROM revoked_access_tokens WHERE token_hash = ANY($1::text[])',
          [[expired, live]],
        ),
      ).toEqual([{ token_hash: live }]);
    } finally {
      await dataSource.query(
        'DELETE FROM revoked_access_tokens WHERE token_hash = ANY($1::text[])',
        [[expired, live]],
      );
    }
    await http
      .get('/store/my-stores')
      .auth(first.body.access_token, bearer)
      .expect(401);
    await http
      .get('/store/my-stores')
      .auth(second.body.access_token, bearer)
      .expect(200);
    await http.post('/auth/logout').auth(legacyToken, bearer).expect(204);
    await http.get('/store/my-stores').auth(legacyToken, bearer).expect(401);
    await http
      .get('/store/my-stores')
      .auth(independentToken, bearer)
      .expect(200);
  });

  it('rejects malformed, unknown and expired password-reset tokens', async () => {
    const token = 'ab'.repeat(32);
    await dataSource.getRepository(User).update(foreignOwner.id, {
      passwordResetHash: createHash('sha256').update(token).digest('hex'),
      passwordResetExpiresAt: new Date(Date.now() - 1000),
    });
    for (const candidate of ['malformed', 'cd'.repeat(32), token]) {
      await request(app.getHttpServer())
        .post('/auth/password-reset/confirm')
        .send({ token: candidate, password: 'Local-password-test' })
        .expect(400);
    }
  });

  it('requires tenant access to protected management reads', async () => {
    for (const path of [
      (id) => `/order/store/${id}`,
      (id) => `/product/manage/store/${id}`,
      (id) => `/installed-plugins/store/${id}`,
      (id) => `/store-team/store/${id}/roles`,
      (id) => `/store-team/store/${id}/members`,
    ] as ((id: string) => string)[]) {
      await request(app.getHttpServer())
        .get(path(store.id))
        .auth(token, { type: 'bearer' })
        .expect(200);
      await request(app.getHttpServer())
        .get(path(foreignStore.id))
        .auth(token, { type: 'bearer' })
        .expect(403);
      await request(app.getHttpServer()).get(path(store.id)).expect(401);
    }
    const order = await dataSource.getRepository(Order).save({
      store_id: foreignStore.id,
      total: 500,
      paymentMethod: 'cash',
      status: 'PROCESSING',
    });
    for (const suffix of ['', '/invoice-status', '/invoice-billing-details']) {
      await request(app.getHttpServer())
        .get(`/order/${order.id}${suffix}`)
        .auth(token, { type: 'bearer' })
        .expect(403);
    }
    const categories = dataSource.getRepository(Category);
    const category = await categories.save({
      store: foreignStore,
      name: 'Protected category',
      slug: 'protected-category',
    });
    const products = dataSource.getRepository(Product);
    const product = await products.save({
      storeId: foreignStore.id,
      categoryId: category.id,
      name: 'Protected product',
      price: 100,
      stock: 1,
    });
    await request(app.getHttpServer())
      .patch(`/product/${product.id}`)
      .query({ storeId: store.id })
      .auth(token, { type: 'bearer' })
      .send({ name: 'Revised name' })
      .expect(403);
    expect((await products.findOneByOrFail({ id: product.id })).name).toBe(
      product.name,
    );
    const createRole = (id: string) =>
      request(app.getHttpServer())
        .post(`/store-team/store/${id}/roles`)
        .auth(token, { type: 'bearer' })
        .send({ name: 'Fixture role', canManageOrders: true });
    await createRole(foreignStore.id).expect(403);
    await createRole(store.id).expect(201);
  });

  it('accepts catalog writes according to live store grants and preserves rows for denied writes', async () => {
    const shops = dataSource.getRepository(Store);
    const accounts = dataSource.getRepository(User);
    const roles = dataSource.getRepository(StoreRole);
    const members = dataSource.getRepository(StoreMember);
    const products = dataSource.getRepository(Product);
    const coupons = dataSource.getRepository(Coupon);
    const categories = dataSource.getRepository(Category);
    const audits = dataSource.getRepository(AuditLog);
    const key = randomUUID();
    const shop = await shops.save({ name: key, slug: key, owner });
    const [admin, single, combined, unassigned, revoked, removed] =
      await accounts.save(
        [Role.ADMIN, Role.USER, Role.USER, Role.USER, Role.USER, Role.USER].map(
          (role, index) => ({
            email: `catalog-matrix-${index}-${key}@example.test`,
            role,
            password: 'synthetic-only',
          }),
        ),
      );
    const [catalog, catalogAndOrders, revokedRole] = await roles.save([
      { name: 'Catalog', store: shop, canManageProducts: true },
      {
        name: 'Catalog and orders',
        store: shop,
        canManageProducts: true,
        canManageOrders: true,
      },
      { name: 'Revoked catalog', store: shop, canManageProducts: true },
    ]);
    const jwt = app.get(JwtService);
    const tokenFor = (actor: User) => signFixtureSession(jwt, actor);
    const actors = {
      owner: token,
      admin: tokenFor(admin),
      single: tokenFor(single),
      combined: tokenFor(combined),
      unassigned: tokenFor(unassigned),
      revoked: tokenFor(revoked),
      removed: tokenFor(removed),
      foreign: tokenFor(foreignOwner),
    };
    const http = request(app.getHttpServer());
    const bearer = { type: 'bearer' as const };
    const call = (
      actor: keyof typeof actors,
      method: 'post' | 'patch' | 'delete',
      path: string,
      data?: object,
    ) => {
      const req = http[method](path).auth(actors[actor], bearer);
      return data ? req.send(data) : req;
    };
    try {
      await members.save([
        { store: shop, user: single, role: catalog },
        { store: shop, user: combined, role: catalogAndOrders },
        { store: shop, user: unassigned },
        { store: shop, user: revoked, role: revokedRole },
      ]);
      const removedMember = await members.save({
        store: shop,
        user: removed,
        role: catalog,
      });
      await call(
        'owner',
        'delete',
        `/store-team/store/${shop.id}/roles/${revokedRole.id}`,
      ).expect(200);
      await call(
        'owner',
        'delete',
        `/store-team/store/${shop.id}/members/${removedMember.id}`,
      ).expect(200);

      const makeProduct = {
        name: 'Catalog fixture',
        categoryName: 'Catalog test',
        price: 2500,
        stock: 5,
      };
      const makeCoupon = {
        code: 'CATALOG25',
        discountType: 'PERCENTAGE',
        discountValue: 25,
      };
      const productList = `/product/store/${shop.id}`;
      const couponList = `/coupon/store/${shop.id}`;
      for (const actor of ['owner', 'admin', 'single', 'combined'] as const) {
        const { body: product } = await call(
          actor,
          'post',
          productList,
          makeProduct,
        ).expect(201);
        const { body: coupon } = await call(
          actor,
          'post',
          couponList,
          makeCoupon,
        ).expect(201);
        const productPath = `/product/${product.id}?storeId=${shop.id}`;
        const couponPath = `/coupon/${coupon.id}?storeId=${shop.id}`;
        await call(actor, 'patch', productPath, {
          name: 'Catalog edited',
        }).expect(200);
        await call(actor, 'patch', couponPath, { discountValue: 20 }).expect(
          200,
        );
        expect(
          await products.findOneByOrFail({ id: product.id }),
        ).toMatchObject({ name: 'Catalog edited', stock: 5 });
        expect(await coupons.findOneByOrFail({ id: coupon.id })).toMatchObject({
          discountValue: '20.00',
          usedCount: 0,
        });
        await call(actor, 'delete', productPath).expect(200);
        await call(actor, 'delete', couponPath).expect(200);
        expect(await products.existsBy({ id: product.id })).toBe(false);
        expect(await coupons.existsBy({ id: coupon.id })).toBe(false);
      }

      const { body: product } = await call(
        'owner',
        'post',
        productList,
        makeProduct,
      ).expect(201);
      const { body: coupon } = await call(
        'owner',
        'post',
        couponList,
        makeCoupon,
      ).expect(201);
      const productPath = `/product/${product.id}?storeId=${shop.id}`;
      const couponPath = `/coupon/${coupon.id}?storeId=${shop.id}`;
      const auditCount = await audits.countBy({ storeId: shop.id });
      for (const actor of [
        'unassigned',
        'revoked',
        'removed',
        'foreign',
      ] as const) {
        await call(actor, 'post', productList, {
          ...makeProduct,
          name: 'Forbidden fixture',
        }).expect(403);
        await call(actor, 'patch', productPath, {
          stock: 1,
          expectedStock: 5,
        }).expect(403);
        await call(actor, 'delete', productPath).expect(403);
        await call(actor, 'post', couponList, {
          ...makeCoupon,
          code: 'OTHER25',
        }).expect(403);
        await call(actor, 'patch', couponPath, { discountValue: 90 }).expect(
          403,
        );
        await call(actor, 'delete', couponPath).expect(403);
        expect(await products.findBy({ storeId: shop.id })).toEqual([
          expect.objectContaining({
            id: product.id,
            name: makeProduct.name,
            stock: 5,
          }),
        ]);
        expect(await coupons.findBy({ storeId: shop.id })).toEqual([
          expect.objectContaining({
            id: coupon.id,
            discountValue: '25.00',
            usedCount: 0,
          }),
        ]);
        expect(await audits.countBy({ storeId: shop.id })).toBe(auditCount);
      }

      const makeCategory = { storeId: shop.id, name: 'Standalone category' };
      for (const actor of ['owner', 'admin'] as const) {
        const { body: category } = await call(
          actor,
          'post',
          '/categories',
          makeCategory,
        ).expect(201);
        await call(actor, 'patch', `/categories/${category.id}`, {
          name: 'Standalone edited',
        }).expect(200);
        expect(
          await categories.findOneByOrFail({ id: category.id }),
        ).toMatchObject({ name: 'Standalone edited' });
        await call(actor, 'delete', `/categories/${category.id}`).expect(200);
        expect(await categories.existsBy({ id: category.id })).toBe(false);
      }
      const { body: category } = await call(
        'owner',
        'post',
        '/categories',
        makeCategory,
      ).expect(201);
      for (const actor of [
        'single',
        'combined',
        'unassigned',
        'revoked',
        'removed',
        'foreign',
      ] as const) {
        await call(actor, 'post', '/categories', {
          ...makeCategory,
          name: 'Denied name',
        }).expect(403);
        await call(actor, 'patch', `/categories/${category.id}`, {
          name: 'Denied name',
        }).expect(403);
        await call(actor, 'delete', `/categories/${category.id}`).expect(403);
        expect(
          await categories.findOneByOrFail({ id: category.id }),
        ).toMatchObject({ name: makeCategory.name });
      }
    } finally {
      await audits.delete({ storeId: shop.id });
      await products.delete({ storeId: shop.id });
      await shops.delete(shop.id);
      await accounts.delete(
        [admin, single, combined, unassigned, revoked, removed].map(
          (actor) => actor.id,
        ),
      );
    }
  });

  it('serializes competing COD cancellations and releases one coupon use', async () => {
    const orders = dataSource.getRepository(Order);
    const products = dataSource.getRepository(Product);
    const coupons = dataSource.getRepository(Coupon);
    const audits = dataSource.getRepository(AuditLog);
    const marker = randomUUID();
    const category = await dataSource
      .getRepository(Category)
      .save({ store, name: marker, slug: marker });
    const product = await products.save({
      storeId: store.id,
      categoryId: category.id,
      name: marker,
      stock: 5,
      price: 2500,
    });
    const coupon = await coupons.save({
      storeId: store.id,
      code: marker.toUpperCase(),
      discountType: 'FIXED',
      discountValue: 500,
      scope: 'ALL_PRODUCTS',
      maxUses: 1,
      isActive: true,
    });
    const http = request(app.getHttpServer());
    const created = await http
      .post('/order')
      .set('Idempotency-Key', marker)
      .send({
        store_id: store.id,
        customerName: 'Synthetic COD customer',
        customerEmail: 'cod@example.test',
        city: 'Budapest',
        address: 'Test 1',
        phone: '01000000',
        total: 2500,
        paymentMethod: 'cash',
        couponCode: marker,
        items: [
          {
            product_id: product.id,
            product_name: marker,
            unit_price: 2500,
            quantity: 1,
          },
        ],
      })
      .expect(201);
    const id = created.body.id;
    const cancel = () =>
      http
        .patch(`/order/${id}`)
        .query({ storeId: store.id })
        .auth(token, { type: 'bearer' })
        .send({ status: 'CANCELLED' });
    const lock = dataSource.createQueryRunner();
    try {
      expect(await orders.findOneByOrFail({ id })).toMatchObject({
        status: 'PROCESSING',
        paymentMethod: 'cash',
        total: '2000.00',
        couponId: coupon.id,
      });
      expect(await products.findOneByOrFail({ id: product.id })).toMatchObject({
        stock: 4,
      });
      expect(await coupons.findOneByOrFail({ id: coupon.id })).toMatchObject({
        usedCount: 1,
      });
      await lock.connect();
      await lock.startTransaction();
      await lock.manager.findOneOrFail(Order, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      const [{ pid }] = await lock.query('SELECT pg_backend_pid() AS pid');
      const completed: { status: number; message?: string }[] = [];
      const runCancellation = () =>
        cancel().then((result) => {
          completed.push({
            status: result.status,
            message: result.body.message,
          });
          return result.status;
        });
      const attempts = Promise.all([runCancellation(), runCancellation()]);
      void attempts.catch(() => undefined);
      try {
        const deadline = Date.now() + 4000;
        let waiting = 0;
        while (waiting < 2 && !completed.length && Date.now() < deadline) {
          const [activity] = await dataSource.query(
            `WITH RECURSIVE blocked(pid) AS (
               SELECT $1::int
               UNION
               SELECT activity.pid FROM pg_stat_activity AS activity JOIN blocked
                 ON blocked.pid = ANY(pg_blocking_pids(activity.pid))
               WHERE activity.datname = current_database() AND activity.wait_event_type = 'Lock'
             )
             SELECT count(*)::int - 1 AS waiting FROM blocked`,
            [pid],
          );
          waiting = activity.waiting;
          if (waiting < 2)
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        expect({ waiting, completed }).toEqual({ waiting: 2, completed: [] });
      } finally {
        await lock.rollbackTransaction();
        await attempts;
      }
      expect((await attempts).sort()).toEqual([200, 409]);
      await cancel().expect(400);

      expect(await orders.findOneByOrFail({ id })).toMatchObject({
        status: 'CANCELLED',
        paymentMethod: 'cash',
        total: '2000.00',
        couponReleaseState: 'RELEASED',
        stripePaymentIntentId: null,
        invoiceAttemptState: null,
        invoiceNumber: null,
      });
      // The existing merchant cancellation releases the coupon. Physical stock is corrected separately.
      expect(await products.findOneByOrFail({ id: product.id })).toMatchObject({
        stock: 4,
      });
      expect(await coupons.findOneByOrFail({ id: coupon.id })).toMatchObject({
        usedCount: 0,
      });
      expect(
        await dataSource
          .getRepository(ProductReservation)
          .countBy({ session_id: id }),
      ).toBe(0);
      expect(
        await dataSource
          .getRepository(CheckoutAttempt)
          .countBy({ orderId: id }),
      ).toBe(1);
      expect(
        await audits.countBy({ entityId: id, action: 'ORDER_STATUS_CHANGED' }),
      ).toBe(1);

      // A verified return is a separate stock edit. A stale replay must fail.
      const returnToStock = () =>
        http
          .patch(`/product/${product.id}`)
          .query({ storeId: store.id })
          .auth(token, { type: 'bearer' })
          .send({ stock: 5, expectedStock: 4 });
      await returnToStock().expect(200);
      await returnToStock().expect(409);
      expect(await products.findOneByOrFail({ id: product.id })).toMatchObject({
        stock: 5,
      });
      expect(await coupons.findOneByOrFail({ id: coupon.id })).toMatchObject({
        usedCount: 0,
      });
    } finally {
      await lock.release();
      await audits.delete([{ entityId: id }, { entityId: product.id }]);
      await dataSource.getRepository(CheckoutAttempt).delete({ orderId: id });
      await orders.delete(id);
      await coupons.delete(coupon.id);
      await products.delete(product.id);
      await dataSource.getRepository(Category).delete(category.id);
    }
  });

  it('enforces every merchant and admin status transition for cash, COD and card orders', async () => {
    const orders = dataSource.getRepository(Order);
    const users = dataSource.getRepository(User);
    const roles = dataSource.getRepository(StoreRole);
    const members = dataSource.getRepository(StoreMember);
    const audits = dataSource.getRepository(AuditLog);
    const key = randomUUID();
    const [admin, delegate, member] = await users.save(
      [Role.ADMIN, Role.USER, Role.USER].map((role, index) => ({
        role,
        email: `order-states-${index}-${key}@example.test`,
        password: 'unused-synthetic-hash',
      })),
    );
    const role = await roles.save({ store, name: key, canManageOrders: true });
    const [delegation, ordinaryMembership] = await members.save([
      { store, user: delegate, role },
      { store, user: member },
    ]);
    const jwt = app.get(JwtService);
    const http = request(app.getHttpServer());
    const patch = (id: string, next: string, actor: User) =>
      http
        .patch(`/order/${id}`)
        .query({ storeId: store.id })
        .auth(signFixtureSession(jwt, actor), { type: 'bearer' })
        .send({ status: next });
    const states = [
      'PENDING',
      'PROCESSING',
      'SHIPPED',
      'DELIVERED',
      'CANCELLED',
    ] as const;
    // Columns use the order in states. The table covers the direct PATCH operation.
    const cashAdmin = [
      [200, 200, 200, 409, 200],
      [400, 200, 200, 409, 200],
      [400, 400, 200, 409, 400],
      [400, 400, 400, 200, 400],
      [400, 400, 400, 409, 200],
    ];
    const cardAdmin = [
      [200, 400, 400, 400, 400],
      [400, 200, 200, 200, 400],
      [400, 400, 200, 200, 400],
      [400, 400, 400, 200, 400],
      [400, 400, 400, 400, 200],
    ];
    const orderIds: string[] = [];
    const check = async (
      original: Order,
      next: string,
      actor: User,
      status: number,
    ) => {
      const { id } = original;
      const result = await patch(id, next, actor);
      expect({
        payment: original.paymentMethod,
        from: original.status,
        to: next,
        actor: actor.role,
        status: result.status,
      }).toEqual({
        payment: original.paymentMethod,
        from: original.status,
        to: next,
        actor: actor.role,
        status,
      });
      expect(await orders.findOneByOrFail({ id })).toMatchObject({
        status: status === 200 ? next : original.status,
        paymentMethod: original.paymentMethod,
        total: '500.00',
        invoiceAttemptState: null,
        invoiceNumber: null,
        stripePaymentIntentId: null,
      });
    };
    try {
      for (const paymentMethod of ['cash', 'cod', 'card']) {
        const table = paymentMethod === 'card' ? cardAdmin : cashAdmin;
        const fixtures = await orders.save(
          states.flatMap((status) =>
            states.map(() => ({
              store_id: store.id,
              paymentMethod,
              status,
              total: 500,
            })),
          ),
        );
        orderIds.push(...fixtures.map((order) => order.id));
        for (const [fromIndex, from] of states.entries()) {
          for (const [toIndex, next] of states.entries()) {
            const order = fixtures[fromIndex * states.length + toIndex];
            await check(
              order,
              next,
              delegate,
              fromIndex >= 2 ? 400 : table[fromIndex][toIndex],
            );
            await orders.update(order.id, { status: from });
            await check(order, next, admin, table[fromIndex][toIndex]);
          }
        }
      }
      const order = await orders.save({
        store_id: store.id,
        status: 'PROCESSING',
        paymentMethod: 'cash',
        total: 500,
      });
      orderIds.push(order.id);
      await patch(order.id, 'SHIPPED', member).expect(403);
      await patch(order.id, 'SHIPPED', foreignOwner).expect(403);
      await roles.delete(role.id);
      await patch(order.id, 'SHIPPED', delegate).expect(403);
      expect(await orders.findOneByOrFail({ id: order.id })).toMatchObject({
        status: 'PROCESSING',
        invoiceAttemptState: null,
      });
      expect(await audits.countBy({ entityId: order.id })).toBe(0);
    } finally {
      if (orderIds.length) {
        await audits.delete({ entityId: In(orderIds) });
        await orders.delete(orderIds);
      }
      await members.delete([delegation.id, ordinaryMembership.id]);
      await roles.delete(role.id);
      await users.delete([admin.id, delegate.id, member.id]);
    }
  }, 30_000);

  it('enforces the PostgreSQL management matrix for both tenants and revoked grants', async () => {
    const users = dataSource.getRepository(User);
    const members = dataSource.getRepository(StoreMember);
    const roles = dataSource.getRepository(StoreRole);
    const orders = dataSource.getRepository(Order);
    const plugins = dataSource.getRepository(Plugin);
    const installations = dataSource.getRepository(InstalledPlugin);
    const notifications = dataSource.getRepository(Notification);
    const audits = dataSource.getRepository(AuditLog);
    const key = randomUUID();
    const accounts = await users.save(
      [Role.ADMIN, Role.USER, Role.USER].map((role, index) => ({
        email: `matrix-${index}-${key}@example.test`,
        password: 'unused-synthetic-hash',
        role,
      })),
    );
    const [admin, staff, buyer] = accounts;
    const jwt = app.get(JwtService);
    const bearer = (account: User) => signFixtureSession(jwt, account);
    const role = await roles.save({
      store,
      name: 'Matrix manager',
      canManageOrders: true,
      canManagePlugins: true,
      canManageTeam: true,
      canViewAuditLogs: true,
      canManageCustomers: true,
    });
    const otherRole = await roles.save({
      store: foreignStore,
      name: 'Other matrix manager',
    });
    const staffMembership = await members.save({ store, user: staff, role });
    const otherMembership = await members.save({
      store: foreignStore,
      user: foreignOwner,
      role: otherRole,
    });
    const [ownOrder, otherOrder] = await orders.save(
      [store, foreignStore].map((shop) => ({
        store_id: shop.id,
        user_id: buyer.id,
        total: 500,
        status: 'PROCESSING',
        paymentMethod: 'cash',
        invoiceAttemptState: 'RECONCILIATION_REQUIRED' as const,
      })),
    );
    const plugin = await plugins.save({
      name: key,
      identifier: key,
      version: '1',
      sdk_version: '1',
    });
    const [ownPlugin, otherPlugin] = await installations.save(
      [store, foreignStore].map((shop) => ({
        store_id: shop.id,
        plugin_id: plugin.id,
        config: { apiKey: 'local-fixture-only' },
      })),
    );
    const log = await audits.save({
      storeId: store.id,
      action: 'MATRIX_FIXTURE',
      entityType: 'INSTALLED_PLUGIN',
      metadata: { config: { apiKey: 'local-fixture-only' }, retained: true },
    });
    const fixtureNotice = await notifications.save({
      store_id: foreignStore.id,
      user_id: buyer.id,
      message: 'Autonomous personal notification',
    });
    type Actor = 'admin' | 'owner' | 'otherOwner' | 'staff' | 'buyer' | 'guest';
    const tokens: Record<Actor, string | undefined> = {
      admin: bearer(admin),
      owner: bearer(owner),
      otherOwner: bearer(foreignOwner),
      staff: bearer(staff),
      buyer: bearer(buyer),
      guest: undefined,
    };
    type Method = 'get' | 'post' | 'patch' | 'delete';
    const http = request(app.getHttpServer());
    const call = (
      actor: Actor,
      method: Method,
      path: string,
      body?: Record<string, unknown>,
    ) => {
      const req = http[method](path);
      const accessToken = tokens[actor];
      if (accessToken) req.auth(accessToken, { type: 'bearer' });
      if (body) req.send(body);
      return req;
    };
    const check = (
      actor: Actor,
      method: Method,
      path: string,
      expected: number,
    ) =>
      call(actor, method, path).expect(({ status }) => {
        if (status !== expected) {
          throw new Error(
            `Matrix actor=${actor} route=${method.toUpperCase()} ${path} expected=${expected} got=${status}`,
          );
        }
      });
    const managementReads = [
      `/order/store/${store.id}`,
      `/order/${ownOrder.id}/invoice-status`,
      `/order/${ownOrder.id}/invoice-billing-details`,
      `/installed-plugins/store/${store.id}`,
      `/installed-plugins/${ownPlugin.id}`,
      `/audit-logs/store/${store.id}`,
      `/store-team/store/${store.id}/roles`,
      `/store-team/store/${store.id}/members`,
      `/notifications/store/${store.id}/marketing-status`,
    ];
    const adminReads = [
      '/order',
      '/installed-plugins',
      '/audit-logs/admin',
      '/auth/login-logs',
    ];
    const recipients = '/notifications/recipient-options';

    try {
      for (const path of managementReads) {
        for (const actor of ['owner', 'staff', 'admin'] as const)
          await check(actor, 'get', path, 200);
        for (const actor of ['buyer', 'otherOwner'] as const)
          await check(actor, 'get', path, 403);
        await check('guest', 'get', path, 401);
      }
      for (const path of adminReads) {
        await check('admin', 'get', path, 200);
        for (const actor of ['buyer', 'staff', 'owner'] as const)
          await check(actor, 'get', path, 403);
        await check('guest', 'get', path, 401);
      }
      const options = `${recipients}?kind=USER&search=${key}&limit=1`;
      const firstRecipient = await call('admin', 'get', `${options}&page=1`)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      const secondRecipient = await call(
        'admin',
        'get',
        `${options}&page=2`,
      ).expect(200);
      expect(firstRecipient.body).toMatchObject({
        total: 3,
        limit: 1,
        items: [expect.objectContaining({ id: expect.any(String) })],
      });
      expect(secondRecipient.body.items[0].id).not.toBe(
        firstRecipient.body.items[0].id,
      );
      expect(Object.keys(firstRecipient.body.items[0]).sort()).toEqual([
        'detail',
        'id',
        'name',
      ]);
      await call(
        'admin',
        'get',
        `${recipients}?kind=STORE&search=${store.slug}`,
      )
        .expect(200)
        .expect(({ body }) =>
          expect(body.items).toContainEqual(
            expect.objectContaining({ id: store.id, name: store.name }),
          ),
        );
      for (const actor of ['buyer', 'staff', 'owner'] as const)
        await check(actor, 'get', options, 403);
      await check('guest', 'get', options, 401);
      await check('admin', 'get', `${recipients}?kind=UNKNOWN`, 400);
      const viewed = await call('buyer', 'get', `/order/${ownOrder.id}`).expect(
        200,
      );
      expect(viewed.body.store).toEqual({
        id: store.id,
        name: store.name,
        slug: store.slug,
      });
      const history = await call('buyer', 'get', '/order/my-orders').expect(
        200,
      );
      expect(
        history.body.find((entry: Order) => entry.id === ownOrder.id).store,
      ).toEqual(viewed.body.store);
      const recentPath = '/order/my-orders?limit=1';
      const firstOrder = await call('buyer', 'get', `${recentPath}&page=1`)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      const secondOrder = await call(
        'buyer',
        'get',
        `${recentPath}&page=2`,
      ).expect(200);
      expect(firstOrder.body.total).toBe(2);
      expect(secondOrder.body.total).toBe(2);
      expect(
        [firstOrder.body.items[0].id, secondOrder.body.items[0].id].sort(),
      ).toEqual([ownOrder.id, otherOrder.id].sort());
      expect(Object.keys(firstOrder.body.items[0]).sort()).toEqual([
        'created_at',
        'id',
        'status',
        'storeName',
        'total',
      ]);
      await call('staff', 'get', recentPath)
        .expect(200)
        .expect({ items: [], total: 0, page: 1, limit: 1 });

      await call('otherOwner', 'get', `/order/${ownOrder.id}`).expect(403);
      const allStoresAudit = await call(
        'admin',
        'get',
        `/audit-logs/admin?storeId=${store.id}`,
      ).expect(200);
      const auditWithoutDirectory = await call(
        'admin',
        'get',
        `/audit-logs/admin?storeId=${store.id}&includeStores=false`,
      ).expect(200);
      expect(allStoresAudit.body.stores).toContainEqual({
        id: store.id,
        name: store.name,
      });
      expect(auditWithoutDirectory.body).toEqual({
        ...allStoresAudit.body,
        stores: [],
      });
      await check(
        'staff',
        'get',
        `/audit-logs/admin?storeId=${store.id}&includeStores=false`,
        403,
      );
      const { body: audit } = await call(
        'staff',
        'get',
        `/audit-logs/store/${store.id}`,
      ).expect(200);
      const masked = audit.logs.find((entry: AuditLog) => entry.id === log.id);
      expect(masked.metadata).toEqual({
        config: { redacted: true },
        retained: true,
      });
      const paymentRequest = {
        orderId: ownOrder.id,
        storeId: store.id,
        amount: 500,
      };
      for (const actor of ['owner', 'staff', 'admin', 'guest'] as const) {
        await call(
          actor,
          'post',
          '/order/create-payment-intent',
          paymentRequest,
        ).expect(403);
      }
      await call(
        'buyer',
        'post',
        '/order/create-payment-intent',
        paymentRequest,
      ).expect(400);
      await call('admin', 'post', `/order/${ownOrder.id}/retry-invoice`).expect(
        409,
      );
      const mutations: {
        method: Method;
        path: string;
        body?: Record<string, unknown>;
      }[] = [
        {
          method: 'patch',
          path: `/order/${otherOrder.id}?storeId=${store.id}`,
          body: { phone: 'fixture' },
        },
        {
          method: 'delete',
          path: `/order/${otherOrder.id}?storeId=${store.id}`,
        },
        {
          method: 'post',
          path: `/order/${otherOrder.id}/reconcile-payment?storeId=${store.id}`,
        },
        { method: 'post', path: `/order/${otherOrder.id}/retry-invoice` },
        {
          method: 'post',
          path: `/order/${otherOrder.id}/reconcile-invoice`,
          body: { documentId: '1' },
        },
        {
          method: 'patch',
          path: `/order/${otherOrder.id}/invoice-billing-details`,
          body: {},
        },
        {
          method: 'post',
          path: `/order/${otherOrder.id}/confirm-delivery`,
          body: { paymentCollected: true, paymentMethod: 'cash' },
        },
        {
          method: 'patch',
          path: `/installed-plugins/${otherPlugin.id}`,
          body: { enabled: false },
        },
        { method: 'delete', path: `/installed-plugins/${otherPlugin.id}` },
        {
          method: 'post',
          path: `/notifications/store/${foreignStore.id}/marketing`,
          body: { message: 'Fixture' },
        },
      ];
      for (const { method, path, body } of mutations) {
        for (const actor of ['owner', 'staff', 'buyer'] as const) {
          const response = await call(actor, method, path, body);
          expect({ method, path, actor, status: response.status }).toEqual({
            method,
            path,
            actor,
            status: 403,
          });
        }
        await call('guest', method, path, body).expect(401);
      }
      expect((await orders.findOneByOrFail({ id: otherOrder.id })).status).toBe(
        'PROCESSING',
      );
      expect(
        (await installations.findOneByOrFail({ id: otherPlugin.id })).enabled,
      ).toBe(true);
      await call(
        'staff',
        'delete',
        `/store-team/store/${store.id}/roles/${otherRole.id}`,
      ).expect(404);
      await call('staff', 'get', '/store-team/store/invalid/roles').expect(400);
      await call(
        'admin',
        'delete',
        `/store-team/store/${store.id}/roles/invalid`,
      ).expect(400);
      const membersPath = `/store-team/store/${store.id}/members`;
      await call('staff', 'post', membersPath, {
        email: buyer.email,
        roleId: otherRole.id,
      }).expect(404);
      await call('owner', 'post', membersPath, {
        email: buyer.email,
        roleId: role.id,
      }).expect(201);
      await call('owner', 'post', membersPath, {
        email: buyer.email,
        roleId: role.id,
      }).expect(400);
      const personal = await call(
        'buyer',
        'get',
        `/notifications/store/${foreignStore.id}`,
      ).expect(200);
      expect(personal.body.map((row: Notification) => row.id)).toContain(
        fixtureNotice.id,
      );
      await call(
        'owner',
        'delete',
        `/notifications/store/${foreignStore.id}/delete-all`,
      ).expect(200);
      expect(await notifications.existsBy({ id: fixtureNotice.id })).toBe(true);
      for (const actor of ['owner', 'staff', 'buyer'] as const) {
        await call(actor, 'post', '/notifications/send-user', {
          user_id: buyer.id,
          message: 'Fixture',
        }).expect(403);
        await call(actor, 'patch', `/user/${buyer.id}/admin-update`, {
          role: Role.ADMIN,
        }).expect(403);
        await call(actor, 'delete', `/user/${buyer.id}/admin-delete`).expect(
          403,
        );
      }
      await call('admin', 'post', '/notifications/send-user', {
        user_id: buyer.id,
        message: 'Matrix notice',
      }).expect(201);
      expect(
        await notifications.existsBy({
          user_id: buyer.id,
          message: 'Matrix notice',
        }),
      ).toBe(true);
      const accessPath = `/store-team/store/${store.id}/access/audit-logs`;
      const removalPath = `${membersPath}/${staffMembership.id}`;
      await call('staff', 'get', accessPath).expect(204);
      await call('otherOwner', 'delete', removalPath).expect(403);
      await call(
        'staff',
        'delete',
        `${membersPath}/${otherMembership.id}`,
      ).expect(404);
      await call('owner', 'delete', removalPath).expect(200);
      expect(await members.existsBy({ id: staffMembership.id })).toBe(false);
      await call('staff', 'get', accessPath).expect(403);
      for (const path of managementReads)
        await check('staff', 'get', path, 403);
      const revokedWrites: typeof mutations = [
        {
          method: 'patch',
          path: `/order/${ownOrder.id}?storeId=${store.id}`,
          body: { phone: 'synthetic revoked attempt' },
        },
        {
          method: 'post',
          path: `/order/${ownOrder.id}/reconcile-payment?storeId=${store.id}`,
        },
        { method: 'post', path: `/order/${ownOrder.id}/retry-invoice` },
        {
          method: 'post',
          path: `/order/${ownOrder.id}/reconcile-invoice`,
          body: { documentId: '1' },
        },
        {
          method: 'patch',
          path: `/order/${ownOrder.id}/invoice-billing-details`,
          body: {},
        },
        {
          method: 'post',
          path: `/order/${ownOrder.id}/confirm-delivery`,
          body: { paymentCollected: true, paymentMethod: 'cash' },
        },
        {
          method: 'patch',
          path: `/installed-plugins/${ownPlugin.id}`,
          body: { enabled: false },
        },
        { method: 'delete', path: `/installed-plugins/${ownPlugin.id}` },
        {
          method: 'post',
          path: `/notifications/store/${store.id}/marketing`,
          body: { message: 'Fixture revoked campaign' },
        },
      ];
      for (const { method, path, body } of revokedWrites) {
        const response = await call('staff', method, path, body);
        expect({ method, path, status: response.status }).toEqual({
          method,
          path,
          status: 403,
        });
      }
      expect(await orders.findOneByOrFail({ id: ownOrder.id })).toMatchObject({
        status: 'PROCESSING',
        invoiceAttemptState: 'RECONCILIATION_REQUIRED',
      });
      expect(
        (await installations.findOneByOrFail({ id: ownPlugin.id })).enabled,
      ).toBe(true);

      await call('admin', 'patch', `/user/${buyer.id}/admin-update`, {
        role: Role.STORE_OWNER,
      }).expect(200);
      await call('buyer', 'get', `/user/${buyer.id}`).expect(401);
      await call('admin', 'delete', `/user/${buyer.id}/admin-delete`).expect(
        200,
      );
      expect(await users.existsBy({ id: buyer.id })).toBe(false);
    } finally {
      await notifications.delete({
        user_id: In(accounts.map((account) => account.id)),
      });
      await audits.delete(log.id);
      await audits.delete({
        entityId: staffMembership.id,
        action: 'STORE_MEMBER_REMOVED',
      });
      await audits.delete({
        actorUserId: In([admin.id, staff.id]),
        storeId: store.id,
      });
      await installations.delete([ownPlugin.id, otherPlugin.id]);
      await plugins.delete(plugin.id);
      await orders.delete([ownOrder.id, otherOrder.id]);
      await members.delete([staffMembership.id, otherMembership.id]);
      await roles.delete([role.id, otherRole.id]);
      await users.delete(accounts.map((account) => account.id));
    }
  }, 15_000);

  it('restricts plugin catalog lifecycle to admins and hides unavailable entries from merchants', async () => {
    const http = request(app.getHttpServer());
    const users = dataSource.getRepository(User);
    const plugins = dataSource.getRepository(Plugin);
    const key = `catalog-${randomUUID()}`;
    const admin = await users.save({
      email: `${key}@example.test`,
      password: 'unused',
      role: Role.ADMIN,
    });
    const adminToken = app
      .get(JwtService)
      .sign({ sub: admin.id, role: admin.role, pv: 0 });
    const dto = {
      name: key,
      identifier: key,
      version: '1.0.0',
      sdk_version: '1',
      category: 'other',
    };
    const bearer = { type: 'bearer' as const };

    try {
      await http.post('/plugins').send(dto).expect(401);
      await http.post('/plugins').auth(token, bearer).send(dto).expect(403);
      const created = await http
        .post('/plugins')
        .auth(adminToken, bearer)
        .send(dto)
        .expect(201);
      const detail = `/plugins/${created.body.id}`;
      await http.get('/plugins/all').auth(token, bearer).expect(403);
      const active = await http.get('/plugins').auth(token, bearer).expect(200);
      expect(active.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: created.body.id }),
        ]),
      );
      await http.get(detail).auth(token, bearer).expect(200);
      await http
        .patch(detail)
        .auth(token, bearer)
        .send({ description: 'fixture' })
        .expect(403);
      await http
        .patch(detail)
        .auth(adminToken, bearer)
        .send({ description: 'fixture' })
        .expect(200);
      await http
        .patch(`${detail}/toggle-active`)
        .auth(token, bearer)
        .send({ is_active: false })
        .expect(403);
      await http
        .patch(`${detail}/toggle-active`)
        .auth(adminToken, bearer)
        .send({ is_active: false })
        .expect(200);
      await http.get(detail).auth(token, bearer).expect(404);
      await http
        .patch(`${detail}/toggle-archive`)
        .auth(token, bearer)
        .send({ is_archived: true })
        .expect(403);
      await http
        .patch(`${detail}/toggle-archive`)
        .auth(adminToken, bearer)
        .send({ is_archived: true })
        .expect(200);
      const archived = await http
        .get('/plugins/all')
        .query({ isArchived: true, search: key })
        .auth(adminToken, bearer)
        .expect(200);
      expect(archived.body).toEqual([
        expect.objectContaining({
          id: created.body.id,
          is_archived: true,
          is_active: false,
        }),
      ]);
      await http.delete(detail).auth(token, bearer).expect(403);
      await http.delete(detail).auth(adminToken, bearer).expect(200);
      expect(await plugins.existsBy({ identifier: key })).toBe(false);
    } finally {
      await plugins.delete({ identifier: key });
      await users.delete(admin.id);
    }
  });

  it('TR2: verifies EasyPost from the admin logistics catalog through a merchant installation', async () => {
    const http = request(app.getHttpServer());
    const users = dataSource.getRepository(User);
    const plugins = dataSource.getRepository(Plugin);
    const installs = dataSource.getRepository(InstalledPlugin);
    const admin = await users.save({
      email: randomUUID() + '@example.test',
      password: 'unused',
      role: Role.ADMIN,
    });
    const bearer = { type: 'bearer' as const };
    const previousKey = process.env.PLUGIN_CONFIG_ACTIVE_KEY;
    const previousKeys = process.env.PLUGIN_CONFIG_KEYS;
    process.env.PLUGIN_CONFIG_ACTIVE_KEY = 'e2e';
    process.env.PLUGIN_CONFIG_KEYS = JSON.stringify({
      e2e: randomBytes(32).toString('base64url'),
    });
    const mock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(globalThis.Response.json({ trackers: [] }));
    let pluginId: string | undefined;
    try {
      const created = await http
        .post('/plugins')
        .auth(signFixtureSession(app.get(JwtService), admin), bearer)
        .send({
          name: randomUUID(),
          identifier: 'easypost-shipping',
          category: 'logistics',
          version: '1',
          sdk_version: '1',
          ui_manifest: {
            authType: 'API_KEY',
            fields: [{ name: 'apiKey', type: 'password', label: 'API key' }],
          },
        })
        .expect(201);
      pluginId = (created.body as Plugin).id;
      const installed = await http
        .post('/installed-plugins')
        .auth(token, bearer)
        .send({
          store_id: store.id,
          plugin_id: pluginId,
          enabled: true,
          config: { apiKey: 'synthetic_only_key' },
        })
        .expect(201);
      expect(installed.text).not.toContain('synthetic_only_key');
      const path =
        '/installed-plugins/' +
        (installed.body as InstalledPlugin).id +
        '/check-shipping';
      await http.post(path).auth(token, bearer).expect(201, { verified: true });
      expect(mock).toHaveBeenCalledTimes(1);
    } finally {
      mock.mockRestore();
      if (previousKey === undefined)
        delete process.env.PLUGIN_CONFIG_ACTIVE_KEY;
      else process.env.PLUGIN_CONFIG_ACTIVE_KEY = previousKey;
      if (previousKeys === undefined) delete process.env.PLUGIN_CONFIG_KEYS;
      else process.env.PLUGIN_CONFIG_KEYS = previousKeys;
      if (pluginId) {
        await installs.delete({ plugin_id: pluginId });
        await plugins.delete(pluginId);
      }
      await users.delete(admin.id);
    }
  });

  it('binds tracking only after confirmed delivery of the provider response and recovers by GET', async () => {
    const http = request(app.getHttpServer());
    const plugins = dataSource.getRepository(Plugin);
    const installs = dataSource.getRepository(InstalledPlugin);
    const orders = dataSource.getRepository(Order);
    const plugin = await plugins.save({
      name: randomUUID(),
      identifier: 'easypost-shipping',
      category: 'shipping',
      version: '1',
      sdk_version: '1',
    });
    const installation = await installs.save({
      store_id: store.id,
      plugin_id: plugin.id,
      enabled: true,
      config: { apiKey: 'synthetic_only_key' },
    });
    const create = (store_id: string) =>
      orders.save({ store_id, total: 123, status: 'PROCESSING' });
    const a = await create(store.id),
      b = await create(store.id),
      foreign = await create(foreignStore.id);
    const url = (id: string) =>
      '/installed-plugins/' + installation.id + '/orders/' + id + '/tracking';
    const submit = (id: string, body: unknown) =>
      http
        .post(url(id))
        .auth(token, { type: 'bearer' })
        .send(body as object);
    const parcel = { trackingCode: 'EZ1000000001', carrier: 'USPS' };
    const second = { ...parcel, trackingCode: 'EZ2000000002' };
    const mock = jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new Error('synthetic_only_key'));
    try {
      await http.post(url(a.id)).send(parcel).expect(401);
      const other = app
        .get(JwtService)
        .sign({ sub: foreignOwner.id, role: foreignOwner.role, pv: 0 });
      await http
        .post(url(a.id))
        .auth(other, { type: 'bearer' })
        .send(parcel)
        .expect(403);
      await submit(foreign.id, parcel).expect(404);
      await submit(a.id, { ...parcel, trackerId: 'trk_123456' }).expect(409);
      expect(mock).not.toHaveBeenCalled();
      let release!: (r: globalThis.Response) => void;
      let started!: () => void;
      const seen = new Promise<void>((resolve) => {
        started = resolve;
      });
      mock.mockImplementationOnce(
        () =>
          new Promise<globalThis.Response>((resolve) => {
            release = resolve;
            started();
          }),
      );
      const first = submit(a.id, parcel)
        .expect(201)
        .then((r) => r);
      await Promise.race([
        seen,
        first.then(() => {
          throw new Error('registration skipped');
        }),
      ]);
      await submit(a.id, parcel).expect(409);
      await submit(b.id, parcel).expect(409);
      await http
        .get('/installed-plugins/' + installation.id)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(mock).toHaveBeenCalledTimes(1);
      release(
        globalThis.Response.json({
          tracking_code: parcel.trackingCode,
          carrier: parcel.carrier,
          id: 'trk_123456',
        }),
      );
      const result = await first;
      expect(result.body).toEqual({
        orderId: a.id,
        trackingCode: parcel.trackingCode,
        trackerId: 'trk_123456',
      });
      await submit(a.id, parcel).expect(201, result.body);
      expect(mock).toHaveBeenCalledTimes(1);
      expect(await orders.findOneByOrFail({ id: a.id })).toMatchObject({
        status: 'PROCESSING',
        tracker_id: 'trk_123456',
        tracking_code: parcel.trackingCode,
      });
      mock.mockResolvedValueOnce(globalThis.Response.json({}, { status: 422 }));
      await submit(b.id, second).expect(400);
      const failed = await submit(b.id, second).expect(503);
      expect(failed.text).not.toContain('synthetic_only_key');
      await submit(b.id, second).expect(409);
      expect(mock).toHaveBeenCalledTimes(3);
      expect(
        (await orders.findOneByOrFail({ id: b.id })).tracker_id,
      ).toBeNull();
      const recover = { ...second, trackerId: 'trk_456789' };
      const receipt = () =>
        globalThis.Response.json({
          tracking_code: second.trackingCode,
          carrier: second.carrier,
          id: recover.trackerId,
        });
      mock.mockImplementationOnce(async () => {
        await installs.update(installation.id, { enabled: false });
        return receipt();
      });
      await submit(b.id, recover).expect(400);
      expect(
        (await orders.findOneByOrFail({ id: b.id })).tracker_id,
      ).toBeNull();
      await installs.update(installation.id, { enabled: true });
      mock.mockResolvedValueOnce(receipt());
      await submit(b.id, recover).expect(201);
      expect(mock.mock.calls.at(-1)?.[0]).toBe(
        'https://api.easypost.com/v2/trackers/trk_456789',
      );
      expect((await orders.findOneByOrFail({ id: b.id })).tracker_id).toBe(
        recover.trackerId,
      );
      const logs = await dataSource.query(
        'SELECT action FROM audit_logs WHERE "entityId"=$1 ORDER BY "createdAt"',
        [b.id],
      );
      expect(logs.map((r: { action: string }) => r.action)).toEqual([
        'TRACKING_REQUESTED',
        'TRACKING_REJECTED',
        'TRACKING_REQUESTED',
        'TRACKING_REGISTERED',
      ]);
    } finally {
      mock.mockRestore();
      await orders.delete([a.id, b.id, foreign.id]);
      await installs.delete(installation.id);
      await plugins.delete(plugin.id);
    }
  });

  it('keeps plugin credentials write-only and checks the real installation tenant', async () => {
    const http = request(app.getHttpServer());
    const plugins = dataSource.getRepository(Plugin);
    const installations = dataSource.getRepository(InstalledPlugin);
    const users = dataSource.getRepository(User);
    const members = dataSource.getRepository(StoreMember);
    const roles = dataSource.getRepository(StoreRole);
    const key = randomUUID();
    const [admin, delegate] = await users.save(
      [Role.ADMIN, Role.USER].map((role) => ({
        role,
        email: `${role}-${key}@example.test`,
        password: 'unused',
      })),
    );
    const plugin = await plugins.save({
      name: key,
      identifier: key,
      version: '1',
      sdk_version: '1',
      ui_manifest: {
        authType: 'API_KEY',
        fields: [
          { name: 'credential', type: 'password' },
          { name: 'blockId', type: 'number' },
          { name: 'display', type: 'text' },
        ],
      },
    });
    const role = await roles.save({ store, name: key, canManagePlugins: true });
    const membership = await members.save({ store, user: delegate, role });
    const jwt = app.get(JwtService);
    const bearer = { type: 'bearer' as const };
    const actor = (user: User) => signFixtureSession(jwt, user);
    const install = {
      store_id: store.id,
      plugin_id: plugin.id,
      config: {
        apiKey: 'synthetic-api-key',
        credential: 'synthetic-manifest-value',
        blockId: 17,
        provider: {
          sessions: [
            { refresh_token: 'synthetic-refresh-value', region: 'test' },
          ],
        },
        display: { labels: ['fixture'] },
        legacyOption: { value: 'synthetic-undeclared-secret' },
      },
    };
    const previousKey = process.env.PLUGIN_CONFIG_ACTIVE_KEY;
    const previousKeys = process.env.PLUGIN_CONFIG_KEYS;
    const fixtureKey = randomBytes(32).toString('base64url');
    process.env.PLUGIN_CONFIG_ACTIVE_KEY = 'e2e';
    process.env.PLUGIN_CONFIG_KEYS = JSON.stringify({ e2e: fixtureKey });
    try {
      await http.post('/installed-plugins').send(install).expect(401);
      await http
        .post('/installed-plugins')
        .auth(actor(foreignOwner), bearer)
        .query({ storeId: foreignStore.id })
        .send(install)
        .expect(403);
      const created = await http
        .post('/installed-plugins')
        .auth(actor(delegate), bearer)
        .send(install)
        .expect(201);
      const { id } = created.body as { id: string };
      const runtime = app.get(InstalledPluginService);
      const check = `/installed-plugins/${id}/check-shipping`;
      await http.post(check).expect(401);
      await http.post(check).auth(actor(foreignOwner), bearer).expect(403);
      await http.post(check).auth(actor(delegate), bearer).expect(400);
      const verifyStorage = async (config: unknown) => {
        const stored = (await installations.findOneByOrFail({ id })).config;
        expect(stored).toMatchObject({
          __codexInstalledPluginConfig: 1,
          keyId: 'e2e',
        });
        expect(JSON.stringify(stored)).not.toContain('synthetic-');
        expect(
          (await runtime.findAllByStore(store.id)).find(
            (entry) => entry.id === id,
          )?.config,
        ).toEqual(config);
      };
      await verifyStorage(install.config);
      const checkProjection = (
        row: { config: unknown; configuredSecrets: string[] },
        blockId: number,
      ) => {
        expect(row.config).toEqual({
          blockId,
          display: install.config.display,
        });
        expect(JSON.stringify(row)).not.toContain('legacyOption');
        expect(new Set(row.configuredSecrets)).toEqual(
          new Set(['apiKey', 'credential', 'provider']),
        );
      };
      checkProjection(created.body, 17);
      const read = await http
        .get(`/installed-plugins/${id}`)
        .auth(actor(admin), bearer)
        .expect(200);
      expect(read.headers['cache-control']).toBe('no-store');
      checkProjection(read.body, 17);
      const list = await http
        .get(`/installed-plugins/store/${store.id}`)
        .auth(token, bearer)
        .expect(200);
      checkProjection(
        list.body.find((entry: InstalledPlugin) => entry.id === id),
        17,
      );
      const global = await http
        .get('/installed-plugins')
        .auth(actor(admin), bearer)
        .expect(200);
      checkProjection(
        global.body.find((entry: InstalledPlugin) => entry.id === id),
        17,
      );
      const updated = await http
        .patch(`/installed-plugins/${id}`)
        .auth(actor(delegate), bearer)
        .send({ config: { blockId: 23, display: install.config.display } })
        .expect(200);
      checkProjection(updated.body, 23);
      await verifyStorage({ ...install.config, blockId: 23 });
      const provider = {
        sessions: [{ refresh_token: 'synthetic-replacement', region: 'test' }],
      };
      const rotated = await http
        .patch(`/installed-plugins/${id}`)
        .auth(actor(delegate), bearer)
        .send({
          config: { blockId: 23, display: install.config.display, provider },
        })
        .expect(200);
      checkProjection(rotated.body, 23);
      await verifyStorage({ ...install.config, blockId: 23, provider });
      const logs = await dataSource
        .getRepository(AuditLog)
        .findBy({ storeId: store.id, entityId: id });
      expect(logs).toHaveLength(3);
      expect(JSON.stringify(logs)).not.toContain('synthetic-');
      process.env.PLUGIN_CONFIG_KEYS = JSON.stringify({
        e2e: randomBytes(32).toString('base64url'),
      });
      await http
        .get(`/installed-plugins/${id}`)
        .auth(actor(admin), bearer)
        .expect(503);
      process.env.PLUGIN_CONFIG_KEYS = JSON.stringify({ e2e: fixtureKey });
      await http
        .patch(`/installed-plugins/${id}`)
        .auth(actor(foreignOwner), bearer)
        .send({ store_id: foreignStore.id, config: { blockId: 999 } })
        .expect(403);
      await members.delete(membership.id);
      await http
        .get(`/installed-plugins/${id}`)
        .auth(actor(delegate), bearer)
        .expect(403);
      await http
        .patch(`/installed-plugins/${id}`)
        .auth(actor(delegate), bearer)
        .send({ config: { blockId: 999 } })
        .expect(403);
      await verifyStorage({ ...install.config, blockId: 23, provider });
      await http
        .post('/installed-plugins')
        .auth(actor(delegate), bearer)
        .send(install)
        .expect(403);
      await plugins.update(plugin.id, { is_active: false });
      await http
        .post('/installed-plugins')
        .auth(actor(admin), bearer)
        .send({ ...install, store_id: foreignStore.id })
        .expect(409);
    } finally {
      if (previousKey === undefined)
        delete process.env.PLUGIN_CONFIG_ACTIVE_KEY;
      else process.env.PLUGIN_CONFIG_ACTIVE_KEY = previousKey;
      if (previousKeys === undefined) delete process.env.PLUGIN_CONFIG_KEYS;
      else process.env.PLUGIN_CONFIG_KEYS = previousKeys;
      await installations.delete({ plugin_id: plugin.id });
      await dataSource
        .getRepository(AuditLog)
        .delete({ storeId: store.id, actorUserId: delegate.id });
      await roles.delete(role.id);
      await users.delete([admin.id, delegate.id]);
      await plugins.delete(plugin.id);
    }
  });

  it('projects category store data and protects category writes across tenants', async () => {
    const categories = dataSource.getRepository(Category);
    const http = request(app.getHttpServer());
    const title = `category-access-${randomUUID()}`;
    const [local, other] = await categories.save([
      { store, name: title, slug: title },
      { store: foreignStore, name: title, slug: title },
    ]);
    const fixtureAccount = 'acct_synthetic_category_projection';
    const users = dataSource.getRepository(User);
    const admin = await users.save({
      email: `${title}@example.test`,
      password: 'unused',
      role: Role.ADMIN,
    });
    const adminToken = app
      .get(JwtService)
      .sign({ sub: admin.id, role: admin.role, pv: 0 });
    await dataSource
      .getRepository(Store)
      .update(foreignStore.id, { stripe_account_id: fixtureAccount });
    try {
      const publicCategory = await http
        .get(`/categories/${other.id}`)
        .expect(200);
      expect(publicCategory.body.store).toMatchObject({
        id: foreignStore.id,
        name: foreignStore.name,
        slug: foreignStore.slug,
      });
      expect(publicCategory.body.store).not.toHaveProperty('stripe_account_id');
      const byStore = await http
        .get(`/categories/store/${foreignStore.id}`)
        .expect(200);
      const adminList = await http
        .get('/categories')
        .auth(adminToken, { type: 'bearer' })
        .query({ search: title, storeId: foreignStore.id })
        .expect(200);
      expect(adminList.body.map(({ id }: Category) => id)).toEqual([other.id]);
      expect(byStore.body.map(({ id }: Category) => id)).toContain(other.id);
      for (const category of [...byStore.body, ...adminList.body]) {
        expect(category.store).toEqual(publicCategory.body.store);
        expect(category.store).not.toHaveProperty('owner');
      }
      const list = await http
        .get('/categories')
        .query({ search: title, storeId: foreignStore.id })
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(list.body.map((row: Category) => row.id)).toEqual([local.id]);
      await http
        .patch(`/categories/${other.id}`)
        .auth(token, { type: 'bearer' })
        .send({ name: 'Changed' })
        .expect(403);
      await http
        .delete(`/categories/${other.id}`)
        .auth(token, { type: 'bearer' })
        .expect(403);
      await http
        .patch(`/categories/${local.id}`)
        .auth(token, { type: 'bearer' })
        .send({ name: 'Allowed edit' })
        .expect(200);
      await http
        .delete(`/categories/${local.id}`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect((await categories.findOneByOrFail({ id: other.id })).name).toBe(
        title,
      );
    } finally {
      await dataSource
        .getRepository(Store)
        .update(foreignStore.id, { stripe_account_id: () => 'NULL' });
      await categories.delete([local.id, other.id]);
      await users.delete(admin.id);
    }
  });

  it('protects individual Builder writes and delegated store, analytics and Connect access', async () => {
    const key = randomUUID();
    const users = dataSource.getRepository(User);
    const stores = dataSource.getRepository(Store);
    const pages = dataSource.getRepository(Page);
    const roles = dataSource.getRepository(StoreRole);
    const members = dataSource.getRepository(StoreMember);
    const staff = await users.save({
      email: `acceptance-${key}@example.test`,
      role: Role.USER,
      password: 'unused',
    });
    const shop = await stores.save({ name: key, slug: key, owner });
    const [page, foreignPage] = await pages.save([
      { storeId: shop.id, title: 'Local page', slug: key },
      { storeId: foreignStore.id, title: 'Other page', slug: key },
    ]);
    const role = await roles.save({
      store: shop,
      name: 'Acceptance permission',
      canManageStore: true,
      canManageAnalytics: true,
    });
    await members.save({ store: shop, user: staff, role });
    const jwt = app.get(JwtService);
    const assignedToken = signFixtureSession(jwt, staff);
    const expiredToken = jwt.sign(
      { sub: staff.id, role: staff.role, pv: 0 },
      { expiresIn: -60 },
    );
    const http = request(app.getHttpServer());
    const localStore = `/store/${shop.id}`;
    const analytics = `/analytics/store/${shop.id}`;
    const localPage = `/page/${page.id}`;
    try {
      await http
        .patch(localStore)
        .auth(assignedToken, { type: 'bearer' })
        .send({ name: 'Delegated edit' })
        .expect(200);
      await http
        .patch(`/store/${foreignStore.id}`)
        .auth(assignedToken, { type: 'bearer' })
        .send({ name: 'Other' })
        .expect(403);
      await http
        .get(analytics)
        .auth(assignedToken, { type: 'bearer' })
        .expect(200);
      await http
        .get(analytics)
        .auth(expiredToken, { type: 'bearer' })
        .expect(401);
      await http
        .get(`/analytics/store/${foreignStore.id}`)
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await http
        .get('/analytics/platform')
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await http
        .get('/stripe/connect')
        .query({ storeId: shop.id })
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await http
        .patch('/system-settings')
        .auth(assignedToken, { type: 'bearer' })
        .send({})
        .expect(403);
      await http
        .patch(localPage)
        .auth(assignedToken, { type: 'bearer' })
        .send({ title: 'Fixture' })
        .expect(403);
      const options = `/product/store/${shop.id}/builder-options`;
      await http
        .get(options)
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await roles.update(role.id, { canEditBuilder: true });
      await http
        .get(options)
        .auth(assignedToken, { type: 'bearer' })
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({ items: [], total: 0 });
        });
      await http
        .get(`/product/store/${shop.id}/options`)
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await http
        .get(`/product/store/${foreignStore.id}/builder-options`)
        .query({ storeId: shop.id })
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await roles.update(role.id, { canEditBuilder: false });
      await http
        .get(options)
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);

      await http
        .patch(localPage)
        .auth(token, { type: 'bearer' })
        .send({ storeId: foreignStore.id })
        .expect(403);
      await http
        .patch(localPage)
        .auth(token, { type: 'bearer' })
        .send({ title: 'Updated fixture' })
        .expect(200);
      const component = await http
        .post('/component')
        .auth(token, { type: 'bearer' })
        .send({
          pageId: page.id,
          type: 'TEXT',
          config: { content: { text: 'Fixture' } },
          order: 0,
        })
        .expect(201);
      const path = `/component/${component.body.id}`;
      await http.get(path).expect(200);
      await http
        .patch(path)
        .auth(token, { type: 'bearer' })
        .send({ pageId: foreignPage.id })
        .expect(403);
      await http
        .delete(path)
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await http
        .patch(path)
        .auth(token, { type: 'bearer' })
        .send({ order: 2 })
        .expect(200);
      const persisted = await http.get(path).expect(200);
      expect(persisted.body).toMatchObject({ pageId: page.id, order: 2 });
      await http.delete(path).auth(token, { type: 'bearer' }).expect(200);
      await http.get('/component/invalid').expect(400);
      await http.get('/page/invalid').expect(400);
      await http
        .delete('/component/invalid')
        .auth(token, { type: 'bearer' })
        .expect(400);
      await roles.update(role.id, {
        canManageStore: false,
        canManageAnalytics: false,
      });
      await http
        .get(analytics)
        .auth(assignedToken, { type: 'bearer' })
        .expect(403);
      await http
        .patch(localStore)
        .auth(assignedToken, { type: 'bearer' })
        .send({ name: 'Revoked' })
        .expect(403);
      expect((await stores.findOneByOrFail({ id: shop.id })).name).toBe(
        'Delegated edit',
      );
    } finally {
      await pages.delete(foreignPage.id);
      await stores.delete(shop.id);
      await users.delete(staff.id);
    }
  });

  it('enforces and revokes delegated permissions independently of the bearer lifetime', async () => {
    const users = dataSource.getRepository(User);
    const member = await users.save({
      email: `member-${randomUUID()}@example.test`,
      password: await bcrypt.hash(password, 4),
      role: Role.USER,
    });
    const roles = dataSource.getRepository(StoreRole);
    const role = await roles.save({
      store,
      name: 'Product editor',
      canManageProducts: true,
    });
    const members = dataSource.getRepository(StoreMember);
    const assignment = await members.save({ user: member, store, role });
    try {
      const { body } = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: member.email, password })
        .expect(201);
      const readProducts = (id: string) =>
        request(app.getHttpServer())
          .get(`/product/manage/store/${id}`)
          .auth(body.access_token, { type: 'bearer' });
      await readProducts(store.id).expect(200);
      await readProducts(foreignStore.id).expect(403);
      await request(app.getHttpServer())
        .get(`/store-team/store/${store.id}/members`)
        .auth(body.access_token, { type: 'bearer' })
        .expect(403);
      await roles.update(role.id, { canManageProducts: false });
      await readProducts(store.id).expect(403);
    } finally {
      await members.delete(assignment.id);
      await roles.delete(role.id);
      await dataSource
        .getRepository(LoginAuditLog)
        .delete({ attemptedEmail: member.email });
      await users.delete(member.id);
    }
  });

  it('blocks revoked and removed staff writes without changing team, plugin, or settlement state', async () => {
    const users = dataSource.getRepository(User);
    const roles = dataSource.getRepository(StoreRole);
    const members = dataSource.getRepository(StoreMember);
    const orders = dataSource.getRepository(Order);
    const plugins = dataSource.getRepository(Plugin);
    const installations = dataSource.getRepository(InstalledPlugin);
    const audit = dataSource.getRepository(AuditLog);
    const notices = dataSource.getRepository(Notification);
    const key = randomUUID();
    const [staff, invitee] = await users.save(
      ['staff', 'invitee'].map((name) => ({
        email: `${name}-${key}@example.test`,
        password: 'unused',
        role: Role.USER,
      })),
    );
    const delegation = await roles.save({
      name: key,
      store,
      canManageOrders: true,
      canManageTeam: true,
      canManagePlugins: true,
    });
    const targetRole = await roles.save({ name: `target-${key}`, store });
    const assignment = await members.save({
      user: staff,
      store,
      role: delegation,
    });
    const target = await members.save({
      user: invitee,
      store,
      role: targetRole,
    });
    const definition = await plugins.save({
      name: key,
      identifier: key,
      version: '1',
      sdk_version: '1',
    });
    const installed = await installations.save({
      store_id: store.id,
      plugin_id: definition.id,
      enabled: true,
    });
    const order = await orders.save({
      store_id: store.id,
      total: 2500,
      status: 'SHIPPED',
      paymentMethod: 'cash',
    });
    const card = await orders.save({
      store_id: store.id,
      total: 2500,
      status: 'PENDING',
      paymentMethod: 'card',
      stripePaymentIntentId: `pi_${key.replaceAll('-', '')}`,
      paymentAttemptExpiresAt: new Date(0),
    });
    const payment = jest
      .spyOn(PaymentFactory, 'getProvider')
      .mockImplementation(() => {
        throw new Error(
          'Forbidden requests must stop before selecting a payment provider',
        );
      });
    const invoice = jest
      .spyOn(app.get(InvoiceService), 'processInvoicingForOrder')
      .mockResolvedValue(null);
    const teamPath = `/store-team/store/${store.id}`;
    const http = request(app.getHttpServer());
    const bearer = signFixtureSession(app.get(JwtService), staff);
    const authenticated = (method: 'post' | 'patch' | 'delete', path: string) =>
      http[method](path).auth(bearer, { type: 'bearer' });
    try {
      await http
        .get(`${teamPath}/members`)
        .auth(bearer, { type: 'bearer' })
        .expect(200);
      const auditCount = await audit.countBy({ storeId: store.id });
      const noticeCount = await notices.countBy({ store_id: store.id });
      const roleCount = await roles.countBy({ store: { id: store.id } });
      const memberCount = await members.countBy({ store: { id: store.id } });
      for (const removed of [false, true]) {
        if (removed) await members.delete(assignment.id);
        else await roles.delete(delegation.id);

        await authenticated('post', `${teamPath}/roles`)
          .send({ name: 'Denied role' })
          .expect(403);
        await authenticated(
          'delete',
          `${teamPath}/roles/${targetRole.id}`,
        ).expect(403);
        await authenticated('post', `${teamPath}/members`)
          .send({ email: invitee.email })
          .expect(403);
        await authenticated(
          'delete',
          `${teamPath}/members/${target.id}`,
        ).expect(403);
        await authenticated('post', '/installed-plugins')
          .send({
            store_id: store.id,
            plugin_id: definition.id,
            enabled: false,
          })
          .expect(403);
        await authenticated('patch', `/installed-plugins/${installed.id}`)
          .send({ enabled: false })
          .expect(403);
        await authenticated(
          'delete',
          `/installed-plugins/${installed.id}`,
        ).expect(403);
        await authenticated('post', `/order/${order.id}/confirm-delivery`)
          .send({ paymentCollected: true, paymentMethod: 'cash' })
          .expect(403);
        await authenticated(
          'post',
          `/order/${card.id}/reconcile-payment?storeId=${store.id}`,
        ).expect(403);
        expect(await roles.countBy({ store: { id: store.id } })).toBe(
          roleCount - 1,
        );
        expect(await members.countBy({ store: { id: store.id } })).toBe(
          memberCount - Number(removed),
        );
        expect(
          await members.existsBy({
            id: target.id,
            role: { id: targetRole.id },
          }),
        ).toBe(true);
        expect(
          await installations.countBy({
            store_id: store.id,
            plugin_id: definition.id,
          }),
        ).toBe(1);
        expect(
          await installations.findOneByOrFail({ id: installed.id }),
        ).toMatchObject({ enabled: true });
        expect(await orders.findOneByOrFail({ id: order.id })).toMatchObject({
          status: 'SHIPPED',
          invoiceAttemptState: null,
          invoicePaymentMethod: null,
        });
        expect(await audit.countBy({ storeId: store.id })).toBe(auditCount);
        expect(await notices.countBy({ store_id: store.id })).toBe(noticeCount);
        expect(await orders.findOneByOrFail({ id: card.id })).toMatchObject({
          status: 'PENDING',
          stripePaymentIntentId: card.stripePaymentIntentId,
        });
        expect(invoice).not.toHaveBeenCalled();
        expect(payment).not.toHaveBeenCalled();
      }
    } finally {
      payment.mockRestore();
      invoice.mockRestore();
      await orders.delete([order.id, card.id]);
      await installations.delete(installed.id);
      await plugins.delete(definition.id);
      await members.delete([assignment.id, target.id]);
      await roles.delete([delegation.id, targetRole.id]);
      await users.delete([staff.id, invitee.id]);
    }
  });

  it('persists and audits team invitations independently of notification delivery', async () => {
    const accounts = dataSource.getRepository(User);
    const members = dataSource.getRepository(StoreMember);
    const notices = dataSource.getRepository(Notification);
    const audit = dataSource.getRepository(AuditLog);
    const [notified, delayed] = await accounts.save(
      [1, 2].map(() => ({
        email: `invite-${randomUUID()}@example.test`,
        password: 'unused',
        role: Role.USER,
      })),
    );
    const http = request(app.getHttpServer());
    const path = `/store-team/store/${store.id}/members`;
    const invite = (email: string) =>
      http.post(path).auth(token, { type: 'bearer' }).send({ email });
    const membershipIds: string[] = [];
    try {
      await http.post(path).send({ email: notified.email }).expect(401);
      const { body: first } = await invite(notified.email).expect(201);
      membershipIds.push(first.id);
      expect(
        await notices.countBy({ store_id: store.id, user_id: notified.id }),
      ).toBe(1);
      const failedNotification = jest
        .spyOn(app.get(NotificationService), 'sendToStores')
        .mockRejectedValueOnce(new Error('Synthetic enqueue failure'));
      try {
        const { body: second } = await invite(delayed.email).expect(201);
        membershipIds.push(second.id);
        expect(
          await members.countBy({
            id: second.id,
            store: { id: store.id },
            user: { id: delayed.id },
          }),
        ).toBe(1);
        expect(
          await notices.countBy({ store_id: store.id, user_id: delayed.id }),
        ).toBe(0);
      } finally {
        failedNotification.mockRestore();
      }
      expect(
        await audit.countBy({
          storeId: store.id,
          action: 'STORE_MEMBER_INVITED',
          entityId: In(membershipIds),
        }),
      ).toBe(2);
    } finally {
      if (membershipIds.length) {
        await audit.delete({ storeId: store.id, entityId: In(membershipIds) });
        await members.delete(membershipIds);
      }
      await notices.delete({
        store_id: store.id,
        user_id: In([notified.id, delayed.id]),
      });
      await accounts.delete([notified.id, delayed.id]);
    }
  });

  it('keeps webhook audit details readable for admins and projects legacy payment data', async () => {
    const users = dataSource.getRepository(User);
    const administrator = await users.save({
      email: `audit-admin-${randomUUID()}@example.test`,
      password: await bcrypt.hash(password, 4),
      role: Role.ADMIN,
    });
    const events = dataSource.getRepository(WebhookEvent);
    const trace = await events.save({
      event_type: 'payment_intent.audit-fixture',
      created_at: new Date('2025-01-01T12:00:00.000Z'),
      payload: {
        id: 'evt_synthetic',
        data: {
          object: {
            id: 'pi_synthetic',
            client_secret: 'synthetic-private',
            amount: 100,
          },
        },
      },
    });
    try {
      const { body } = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: administrator.email, password })
        .expect(201);
      const admin = body.access_token;
      await request(app.getHttpServer())
        .post('/system-settings/cache/clear')
        .expect(401);
      await request(app.getHttpServer())
        .post('/system-settings/cache/clear')
        .auth(token, { type: 'bearer' })
        .expect(403);
      await request(app.getHttpServer())
        .post('/system-settings/cache/clear')
        .auth(admin, { type: 'bearer' })
        .expect(201);
      await request(app.getHttpServer())
        .get(`/webhook-events/${trace.id}`)
        .auth(token, { type: 'bearer' })
        .expect(403);
      const detail = await request(app.getHttpServer())
        .get(`/webhook-events/${trace.id}`)
        .auth(admin, { type: 'bearer' })
        .expect(200);
      expect(detail.body.payload.data.object).toEqual({
        id: 'pi_synthetic',
        amount: 100,
        metadata: {},
      });
      const list = await request(app.getHttpServer())
        .get('/webhook-events')
        .query({ search: 'audit-fixture' })
        .auth(admin, { type: 'bearer' })
        .expect(200);
      expect(list.body).toEqual([detail.body]);
      const second = await events.save({
        event_type: trace.event_type,
        created_at: trace.created_at,
        payload: {},
      });
      try {
        const page = (number: number) =>
          request(app.getHttpServer())
            .get('/webhook-events')
            .query({ search: 'audit-fixture', page: number, limit: 1 })
            .auth(admin, { type: 'bearer' })
            .expect(200);
        const firstPage = (await page(1)).body;
        const lastPage = (await page(2)).body;
        expect(firstPage).toMatchObject({ page: 1, limit: 1, hasNext: true });
        expect(lastPage).toMatchObject({ page: 2, limit: 1, hasNext: false });
        expect([firstPage.items[0].id, lastPage.items[0].id]).toEqual(
          [trace.id, second.id].sort().reverse(),
        );
        await request(app.getHttpServer())
          .get('/webhook-events')
          .query({ page: 1, limit: 101 })
          .auth(admin, { type: 'bearer' })
          .expect(400);
        await request(app.getHttpServer())
          .get('/webhook-events')
          .query({ page: 1001 })
          .auth(admin, { type: 'bearer' })
          .expect(400);
        await request(app.getHttpServer())
          .get('/webhook-events')
          .query({ page: 1, search: 'audit-fixture' })
          .auth(token, { type: 'bearer' })
          .expect(200)
          .expect({ page: 1, limit: 50, hasNext: false, items: [] });
      } finally {
        await events.delete(second.id);
      }
    } finally {
      await events.delete(trace.id);
      await dataSource
        .getRepository(LoginAuditLog)
        .delete({ attemptedEmail: administrator.email });
      await users.delete(administrator.id);
    }
  });

  it('pages only the authenticated user’s notifications and preserves the legacy list', async () => {
    const notifications = dataSource.getRepository(Notification);
    const timestamp = new Date('2030-01-01T12:00:00Z');
    const fixtures = await notifications.save([
      {
        user_id: owner.id,
        message: 'Older own',
        created_at: new Date('2029-01-01T12:00:00Z'),
        is_read: true,
      },
      {
        user_id: owner.id,
        message: 'First equal timestamp',
        created_at: timestamp,
      },
      {
        user_id: owner.id,
        message: 'Second equal timestamp',
        created_at: timestamp,
      },
      {
        user_id: foreignOwner.id,
        message: 'Other tenant',
        created_at: timestamp,
      },
    ]);
    const http = request(app.getHttpServer());
    const legacyPath = '/notifications/my-notifications';
    const pagePath = `${legacyPath}/page`;
    const page = (offset: number) =>
      http
        .get(pagePath)
        .auth(token, { type: 'bearer' })
        .query({ offset, limit: 2 });
    try {
      await http.get(pagePath).expect(401);
      await http
        .get(pagePath)
        .auth(token, { type: 'bearer' })
        .query({ limit: 101 })
        .expect(400);
      await http
        .get(pagePath)
        .auth(token, { type: 'bearer' })
        .query({ offset: -1 })
        .expect(400);
      const { body: first } = await page(0).expect(200);
      const { body: second } = await page(2).expect(200);
      const { body: legacy } = await http
        .get(legacyPath)
        .auth(token, { type: 'bearer' })
        .expect(200);
      const [older, tieA, tieB, foreign] = fixtures;
      expect(first).toMatchObject({ nextOffset: 2 });
      expect(first.items.map((entry: Notification) => entry.id)).toEqual(
        [tieA.id!, tieB.id!].sort().reverse(),
      );
      expect(second.items[0].id).toBe(older.id);
      expect([first.total, second.total]).toEqual([
        legacy.length,
        legacy.length,
      ]);
      expect(first.unreadCount).toBe(
        legacy.filter((entry: Notification) => !entry.is_read).length,
      );
      expect(
        [...first.items, ...second.items].map(
          (entry: Notification) => entry.id,
        ),
      ).not.toContain(foreign.id);
      const { body: beyond } = await page(legacy.length).expect(200);
      expect(beyond).toMatchObject({ items: [], nextOffset: null });
    } finally {
      await notifications.delete(fixtures.map((entry) => entry.id!));
    }
  });

  it('limits management pages without truncating the legacy arrays', async () => {
    const orderRepo = dataSource.getRepository(Order);
    const productRepo = dataSource.getRepository(Product);
    const categoryRepo = dataSource.getRepository(Category);
    const notifications = dataSource.getRepository(Notification);
    const users = dataSource.getRepository(User);
    const key = randomUUID();
    const admin = await users.save({
      email: `paging-${key}@example.test`,
      password: 'unused',
      role: Role.ADMIN,
    });
    const adminToken = app
      .get(JwtService)
      .sign({ sub: admin.id, role: admin.role, pv: 0 });
    const [localCategory, foreignCategory] = await categoryRepo.save([
      { store, name: key, slug: key },
      { store: foreignStore, name: key, slug: key },
    ]);
    const date = new Date('2030-01-01T12:00:00Z');
    const savedOrders = await orderRepo.save(
      [store.id, store.id, foreignStore.id].map((store_id) => ({
        store_id,
        total: 500,
        paymentMethod: 'cash',
        created_at: date,
      })),
    );
    const savedProducts = await productRepo.save(
      [
        { storeId: store.id, categoryId: localCategory.id },
        { storeId: store.id, categoryId: localCategory.id },
        { storeId: foreignStore.id, categoryId: foreignCategory.id },
      ].map((product, index) => ({
        ...product,
        name: `${key}-${index}`,
        price: 500,
        stock: 1,
        createdAt: date,
      })),
    );
    const savedNotices = await notifications.save([
      {
        store_id: store.id,
        user_id: owner.id,
        message: 'Own unread',
        created_at: date,
      },
      {
        store_id: store.id,
        user_id: owner.id,
        message: 'Own read',
        created_at: date,
        is_read: true,
      },
      {
        store_id: store.id,
        user_id: foreignOwner.id,
        message: 'Another user',
        created_at: date,
      },
      {
        store_id: foreignStore.id,
        user_id: owner.id,
        message: 'Other shop',
        created_at: date,
      },
    ]);
    const http = request(app.getHttpServer());
    const idList = (rows: { id: string }[]) => rows.map((row) => row.id);
    const shopOrders = `/order/store/${store.id}`;
    const shopProducts = `/product/manage/store/${store.id}`;
    try {
      for (const [path, fixtures] of [
        [shopOrders, savedOrders],
        [shopProducts, savedProducts],
      ] as const) {
        const get = (access = token) =>
          http.get(path).auth(access, { type: 'bearer' });
        const legacy = await get().expect(200);
        const first = await get().query({ page: 1, limit: 1 }).expect(200);
        const second = await get().query({ page: 2, limit: 1 }).expect(200);
        expect(first.body).toMatchObject({
          page: 1,
          limit: 1,
          total: legacy.body.length,
        });
        expect(first.body.items).toHaveLength(1);
        expect(second.body.items).toHaveLength(1);
        expect(idList([...first.body.items, ...second.body.items])).toEqual(
          idList(fixtures.slice(0, 2)).sort().reverse(),
        );
        expect(idList(legacy.body)).not.toContain(fixtures[2].id);
        await get().query({ page: 0 }).expect(400);
        await get().query({ page: 1, limit: 101 }).expect(400);
      }
      await http
        .get(`${shopProducts}/${savedProducts[0].id}`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      await http
        .get(`${shopProducts}/${savedProducts[2].id}`)
        .auth(token, { type: 'bearer' })
        .expect(404);
      await http
        .get(`/product/manage/store/${foreignStore.id}/${savedProducts[2].id}`)
        .auth(token, { type: 'bearer' })
        .expect(403);
      const adminProducts = await http
        .get('/product')
        .query({ search: key, storeId: store.id, page: 1, limit: 1 })
        .auth(adminToken, { type: 'bearer' })
        .expect(200);
      expect(adminProducts.body.total).toBe(2);
      expect(adminProducts.body.items[0].id).toBe(
        idList(savedProducts.slice(0, 2)).sort().reverse()[0],
      );
      const adminUsers = await http
        .get('/user')
        .query({ search: owner.email, storeId: store.id, page: 1, limit: 1 })
        .auth(adminToken, { type: 'bearer' })
        .expect(200);
      expect(adminUsers.body).toMatchObject({
        page: 1,
        total: 1,
        items: [{ id: owner.id }],
      });
      expect(adminUsers.body.items[0]).not.toHaveProperty('password');
      const notices = await http
        .get(`/notifications/store/${store.id}/page`)
        .query({ limit: 100 })
        .auth(token, { type: 'bearer' })
        .expect(200);
      const noticeIds = idList(notices.body.items);
      expect(noticeIds).toEqual(
        expect.arrayContaining(savedNotices.slice(0, 2).map((row) => row.id)),
      );
      expect(noticeIds).not.toContain(savedNotices[2].id);
      expect(noticeIds).not.toContain(savedNotices[3].id);
      expect(notices.body.unreadCount).toBe(
        notices.body.items.filter((row: Notification) => !row.is_read).length,
      );
    } finally {
      await notifications.delete(savedNotices.map((row) => row.id!));
      await productRepo.delete(idList(savedProducts));
      await categoryRepo.delete(idList([localCategory, foreignCategory]));
      await orderRepo.delete(idList(savedOrders));
      await users.delete(admin.id);
    }
  });

  it('persists profile preferences and scopes notification mutations to the actor', async () => {
    const http = request(app.getHttpServer());
    await http
      .patch('/user/preferences')
      .send({ preferences: { language: 'hu' } })
      .expect(401);
    await http
      .patch('/user/preferences')
      .auth(token, { type: 'bearer' })
      .send({ preferences: { language: 'hu' } })
      .expect(200);
    expect(
      (await dataSource.getRepository(User).findOneByOrFail({ id: owner.id }))
        .preferences?.language,
    ).toBe('hu');
    const notifications = dataSource.getRepository(Notification);
    const [mine, theirs] = await notifications.save([
      { user_id: owner.id, store_id: store.id, message: 'Own fixture' },
      {
        user_id: foreignOwner.id,
        store_id: foreignStore.id,
        message: 'Foreign fixture',
      },
    ]);
    try {
      const personal = await http
        .get('/notifications/my-notifications')
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(personal.body.map((row: Notification) => row.id)).toContain(
        mine.id,
      );
      expect(personal.body.map((row: Notification) => row.id)).not.toContain(
        theirs.id,
      );
      await http
        .patch('/notifications/read-all')
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(
        (await notifications.findOneByOrFail({ id: mine.id })).is_read,
      ).toBe(true);
      expect(
        (await notifications.findOneByOrFail({ id: theirs.id })).is_read,
      ).toBe(false);
      await http
        .delete(`/notifications/${mine.id}`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(await notifications.existsBy({ id: mine.id })).toBe(false);
      expect(await notifications.existsBy({ id: theirs.id })).toBe(true);
    } finally {
      await notifications.delete([mine.id!, theirs.id!]);
    }
  });

  it('limits bulk inbox mutations to the authenticated user and selected shop', async () => {
    const http = request(app.getHttpServer());
    const users = dataSource.getRepository(User);
    const notifications = dataSource.getRepository(Notification);
    const buyer = await users.save({
      email: `inbox-${randomUUID()}@example.test`,
      role: Role.USER,
      password: 'unused',
    });
    const access = app
      .get(JwtService)
      .sign({ sub: buyer.id, role: buyer.role, pv: 0 });
    const bearer = { type: 'bearer' as const };
    const [local, otherShop, otherUser] = await notifications.save([
      { user_id: buyer.id, store_id: store.id, message: 'Local inbox fixture' },
      {
        user_id: buyer.id,
        store_id: foreignStore.id,
        message: 'Other shop inbox fixture',
      },
      {
        user_id: foreignOwner.id,
        store_id: store.id,
        message: 'Other user inbox fixture',
      },
    ]);
    try {
      const shopRead = `/notifications/store/${store.id}/read-all`;
      await http.patch(shopRead).expect(401);
      await http
        .patch(shopRead)
        .auth(access, bearer)
        .expect(200)
        .expect({ affected: 1 });
      expect(
        (await notifications.findOneByOrFail({ id: local.id })).is_read,
      ).toBe(true);
      expect(
        (await notifications.findOneByOrFail({ id: otherShop.id })).is_read,
      ).toBe(false);
      expect(
        (await notifications.findOneByOrFail({ id: otherUser.id })).is_read,
      ).toBe(false);
      await http.delete('/notifications/delete-all').expect(401);
      await http
        .delete('/notifications/delete-all')
        .auth(access, bearer)
        .expect(200);
      expect(await notifications.countBy({ user_id: buyer.id })).toBe(0);
      expect(await notifications.existsBy({ id: otherUser.id })).toBe(true);
    } finally {
      await notifications.delete({ user_id: buyer.id });
      await notifications.delete(otherUser.id!);
      await users.delete(buyer.id);
    }
  });

  it('preserves verified and unverified buyer ratings and recalculates product aggregates', async () => {
    const key = randomUUID();
    const users = dataSource.getRepository(User);
    const categories = dataSource.getRepository(Category);
    const products = dataSource.getRepository(Product);
    const orders = dataSource.getRepository(Order);
    const reviews = dataSource.getRepository(Review);
    const category = await categories.save({ store, name: key, slug: key });
    const otherCategory = await categories.save({
      store: foreignStore,
      name: key,
      slug: key,
    });
    const product = await products.save({
      storeId: store.id,
      categoryId: category.id,
      name: key,
      stock: 5,
      price: 500,
    });
    const otherProduct = await products.save({
      storeId: foreignStore.id,
      categoryId: otherCategory.id,
      name: key,
      stock: 3,
      price: 500,
    });
    const [buyer, nonBuyer] = await users.save(
      [0, 1].map((index) => ({
        role: Role.USER,
        email: `rating-${index}-${key}@example.test`,
        password: 'synthetic-only',
      })),
    );
    const delivery = await orders.save({
      store_id: store.id,
      user_id: buyer.id,
      total: 500,
      status: 'DELIVERED',
    });
    await dataSource.getRepository(OrderItem).save({
      order_id: delivery.id,
      product_id: product.id,
      product_name: product.name,
      quantity: 1,
      unit_price: 500,
    });
    const jwt = app.get(JwtService);
    const bearer = { type: 'bearer' as const };
    const http = request(app.getHttpServer());
    const reviewPath = `/reviews/product/${product.id}`;
    const storeWrite = `/reviews/store/${store.id}/product/${product.id}`;
    const eligiblePath = `/reviews/store/${store.id}/eligible-products`;

    const buyerToken = signFixtureSession(jwt, buyer);
    const nonBuyerToken = signFixtureSession(jwt, nonBuyer);
    const reviewIds: string[] = [];
    async function aggregate(count: number, average: number) {
      const current = await products.findOneByOrFail({ id: product.id });
      expect([current.reviewCount, Number(current.averageRating)]).toEqual([
        count,
        average,
      ]);
      const foreign = await products.findOneByOrFail({ id: otherProduct.id });
      expect([
        foreign.reviewCount,
        Number(foreign.averageRating),
        foreign.stock,
      ]).toEqual([0, 0, 3]);
    }

    try {
      await http
        .get(`/reviews/public/store/${store.id}/products`)
        .query({ search: `  ${key.toUpperCase()}  ` })
        .expect(200, [{ id: product.id, name: key }]);
      await http
        .get(`/reviews/public/store/${foreignStore.id}/products`)
        .query({ search: key })
        .expect(200, [{ id: otherProduct.id, name: key }]);
      await http
        .post(reviewPath)
        .auth(buyerToken, bearer)
        .send({ rating: 0 })
        .expect(400);
      expect(await reviews.countBy({ productId: product.id })).toBe(0);
      await http.get(eligiblePath).expect(401);
      await http.get(eligiblePath).auth(nonBuyerToken, bearer).expect(200, []);
      await http
        .get(eligiblePath)
        .auth(buyerToken, bearer)
        .expect(200)
        .expect(({ body }) =>
          expect(body).toEqual([
            expect.objectContaining({ id: product.id, reviewId: null }),
          ]),
        );
      await http
        .post(storeWrite)
        .auth(nonBuyerToken, bearer)
        .send({ rating: 5 })
        .expect(403);
      await http
        .post(`/reviews/store/${foreignStore.id}/product/${product.id}`)
        .auth(buyerToken, bearer)
        .send({ rating: 5 })
        .expect(404);
      const verified = await http
        .post(storeWrite)
        .auth(buyerToken, bearer)
        .send({ rating: 5, title: 'Delivered', comment: 'Synthetic review' })
        .expect(201);
      const verifiedId = verified.body.id;
      reviewIds.push(verifiedId);
      await http
        .get(eligiblePath)
        .auth(buyerToken, bearer)
        .expect(200)
        .expect(({ body }) =>
          expect(body).toEqual([
            expect.objectContaining({
              id: product.id,
              reviewId: verifiedId,
              rating: 5,
            }),
          ]),
        );
      expect(await reviews.findOneByOrFail({ id: verifiedId })).toMatchObject({
        rating: 5,
        userId: buyer.id,
        productId: product.id,
        storeId: store.id,
        isVerifiedPurchase: true,
        comment: 'Synthetic review',
      });
      await aggregate(1, 5);
      await http
        .post(reviewPath)
        .auth(buyerToken, bearer)
        .send({ rating: 1 })
        .expect(409);
      const unverified = await http
        .post(reviewPath)
        .auth(nonBuyerToken, bearer)
        .send({ rating: 3 })
        .expect(201);
      const unverifiedId = unverified.body.id;
      reviewIds.push(unverifiedId);
      expect(await reviews.findOneByOrFail({ id: unverifiedId })).toMatchObject(
        { rating: 3, isVerifiedPurchase: false },
      );
      await aggregate(2, 4);
      const reviewStorePath = `/reviews/public/store/${store.id}`;
      const sorted = await http
        .get(reviewStorePath)
        .query({
          products: product.id,
          sort: 'lowest',
          ratings: '3,5',
          limit: 1,
        })
        .expect(200);
      expect(sorted.body).toMatchObject({
        total: 2,
        items: [{ id: unverifiedId, rating: 3 }],
      });
      expect(sorted.body.items[0]).not.toHaveProperty('userId');
      expect(sorted.body.items[0]).not.toHaveProperty('flagReason');
      const summary = await http.get(`${reviewStorePath}/summary`).expect(200);
      expect(summary.body).toMatchObject({
        count: 2,
        average: 4,
        distribution: [0, 0, 1, 0, 1],
      });
      await http
        .get(`/reviews/public/store/${foreignStore.id}/summary`)
        .expect(200, {
          count: 0,
          average: null,
          distribution: [0, 0, 0, 0, 0],
        });
      await http.get(reviewStorePath).query({ sort: 'unknown' }).expect(400);

      const editPath = `/reviews/${verifiedId}`;
      await http
        .patch(editPath)
        .auth(nonBuyerToken, bearer)
        .send({ rating: 1 })
        .expect(403);
      await http.delete(editPath).auth(nonBuyerToken, bearer).expect(403);
      expect(await reviews.findOneByOrFail({ id: verifiedId })).toMatchObject({
        rating: 5,
        deletedAt: null,
      });
      await aggregate(2, 4);
      await http
        .patch(editPath)
        .auth(buyerToken, bearer)
        .send({ rating: 4, comment: 'Updated review' })
        .expect(200);
      expect(await reviews.findOneByOrFail({ id: verifiedId })).toMatchObject({
        rating: 4,
        comment: 'Updated review',
      });
      await aggregate(2, 3.5);
      const filtered = await http
        .get(reviewPath)
        .query({ verifiedOnly: 'true' })
        .expect(200);
      expect(filtered.body).toEqual([
        expect.objectContaining({
          id: verifiedId,
          rating: 4,
          isVerifiedPurchase: true,
        }),
      ]);
      await http.get(`/reviews/product/${otherProduct.id}`).expect(200, []);
      await http.delete(editPath).auth(buyerToken, bearer).expect(200);
      expect(
        await reviews.findOneOrFail({
          where: { id: verifiedId },
          withDeleted: true,
        }),
      ).toMatchObject({ deletedAt: expect.any(Date) });
      await aggregate(1, 3);
      await http
        .get(`${reviewStorePath}/summary`)
        .expect(200, { count: 1, average: 3, distribution: [0, 0, 1, 0, 0] });
      const remaining = await http.get(reviewPath).expect(200);
      expect(remaining.body.map((row: Review) => row.id)).toEqual([
        unverifiedId,
      ]);
    } finally {
      if (reviewIds.length)
        await dataSource
          .getRepository(AuditLog)
          .delete({ entityId: In(reviewIds) });
      await orders.delete(delivery.id);
      await products.delete([product.id, otherProduct.id]);
      await categories.delete([category.id, otherCategory.id]);
      await users.delete([buyer.id, nonBuyer.id]);
    }
  });

  it('sends one marketing campaign under concurrent requests and honors both opt-outs', async () => {
    const users = dataSource.getRepository(User);
    const orders = dataSource.getRepository(Order);
    const notices = dataSource.getRepository(Notification);
    const stores = dataSource.getRepository(Store);
    const key = randomUUID();
    const shop = await stores.save({ name: key, slug: key, owner });
    const buyers = await users.save(
      [
        { store_opt_outs: { [shop.id]: true } },
        { marketing_opt_out: true },
        { store_opt_outs: { [shop.id]: true } },
      ].map((preferences, index) => ({
        email: `marketing-${index}-${key}@example.test`,
        password: 'unused',
        role: Role.USER,
        preferences,
      })),
    );
    await orders.save(
      [buyers[0], ...buyers].map((user) => ({
        user_id: user.id,
        store_id: shop.id,
        total: 500,
        status: 'DELIVERED',
      })),
    );
    await orders.save({
      user_id: buyers[1].id,
      store_id: foreignStore.id,
      total: 500,
    });
    const http = request(app.getHttpServer());
    const path = `/notifications/store/${shop.id}/marketing`;
    const status = () =>
      http
        .get(path + '-status')
        .auth(token, { type: 'bearer' })
        .expect(200);
    const send = (message: unknown) =>
      http.post(path).auth(token, { type: 'bearer' }).send({ message });
    try {
      expect((await status()).body).toMatchObject({
        totalCustomersCount: 3,
        eligibleCustomersCount: 0,
      });
      const buyerToken = signFixtureSession(app.get(JwtService), buyers[0]);
      await http
        .patch('/user/preferences')
        .auth(buyerToken, { type: 'bearer' })
        .send({ preferences: { store_opt_outs: { [shop.id]: false } } })
        .expect(200);
      const before = (await status()).body;
      expect(before).toMatchObject({
        canSend: true,
        totalCustomersCount: 3,
        eligibleCustomersCount: 1,
      });
      expect(before.cooldownDays).toBeGreaterThan(0);
      await send(44).expect(400);
      const responses = await Promise.all([
        send('First fixture'),
        send('Second fixture'),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([
        201, 400,
      ]);
      expect(
        responses.find((response) => response.status === 201)!.body.count,
      ).toBe(1);
      expect((await status()).body).toMatchObject({
        canSend: false,
        totalCustomersCount: 3,
        eligibleCustomersCount: 1,
      });
      const received = await notices.findBy({ store_id: shop.id });
      expect(received.map((row) => row.user_id)).toEqual([buyers[0].id]);
    } finally {
      await dataSource.getRepository(AuditLog).delete({ storeId: shop.id });
      await orders.delete({ store_id: foreignStore.id, user_id: buyers[1].id });
      await notices.delete({ store_id: shop.id });
      await stores.delete(shop.id);
      await users.delete(buyers.map((user) => user.id));
    }
  });

  it('applies buyer and owner preferences to real order and low-stock notifications', async () => {
    const http = request(app.getHttpServer());
    const users = dataSource.getRepository(User);
    const shops = dataSource.getRepository(Store);
    const notices = dataSource.getRepository(Notification);
    const key = randomUUID();
    const [merchant, buyer] = await users.save([
      {
        email: `preferences-merchant-${key}@example.test`,
        password: 'unused',
        role: Role.STORE_OWNER,
      },
      {
        email: `preferences-buyer-${key}@example.test`,
        password: 'unused',
        role: Role.USER,
      },
    ]);
    const shop = await shops.save({ name: key, slug: key, owner: merchant });
    const category = await dataSource
      .getRepository(Category)
      .save({ store: shop, name: key, slug: key });
    const product = await dataSource.getRepository(Product).save({
      storeId: shop.id,
      categoryId: category.id,
      name: key,
      price: 1500,
      stock: 5,
    });
    const jwt = app.get(JwtService);
    const buyerToken = signFixtureSession(jwt, buyer);
    const merchantToken = signFixtureSession(jwt, merchant);
    const bearer = { type: 'bearer' as const };
    const readNotices = () => notices.findBy({ store_id: shop.id });
    try {
      for (const enabled of [false, true]) {
        await http
          .patch('/user/preferences')
          .auth(merchantToken, bearer)
          .send({
            preferences: {
              store_new_order_alert: enabled,
              store_low_stock_alert: enabled,
            },
          })
          .expect(200);
        await http
          .patch('/user/preferences')
          .auth(buyerToken, bearer)
          .send({ preferences: { email_order_updates: enabled } })
          .expect(200);
        const before = new Set(
          (await readNotices()).map((notice) => notice.id),
        );
        const created = await http
          .post('/order')
          .auth(buyerToken, bearer)
          .set('Idempotency-Key', randomUUID())
          .send({
            store_id: shop.id,
            customerName: 'Synthetic buyer',
            customerEmail: buyer.email,
            city: 'Budapest',
            address: 'Test 1',
            phone: '01000000',
            total: 1500,
            paymentMethod: 'cash',
            items: [
              {
                product_id: product.id,
                product_name: product.name,
                unit_price: 1500,
                quantity: 1,
              },
            ],
          })
          .expect(201);
        expect(created.body.status).toBe('PROCESSING');
        const shipped = await http
          .patch(`/order/${created.body.id}`)
          .query({ storeId: shop.id })
          .auth(merchantToken, bearer)
          .send({ status: 'SHIPPED' })
          .expect(200);
        expect(shipped.body.status).toBe('SHIPPED');
        const delivered = (await readNotices()).filter(
          (notice) => !before.has(notice.id),
        );
        const buyerMessages = delivered
          .filter((notice) => notice.user_id === buyer.id)
          .map((notice) => notice.message);
        const merchantMessages = delivered
          .filter((notice) => notice.user_id === merchant.id)
          .map((notice) => notice.message);
        expect(delivered).toHaveLength(enabled ? 4 : 1);
        expect(buyerMessages).toEqual(
          expect.arrayContaining([expect.stringContaining('Sikeres rendelés')]),
        );
        if (enabled) {
          expect(buyerMessages).toEqual(
            expect.arrayContaining([
              expect.stringContaining('Rendelés frissítés'),
            ]),
          );
          expect(merchantMessages).toHaveLength(2);
          expect(merchantMessages).toEqual(
            expect.arrayContaining([
              expect.stringContaining('Új rendelés érkezett'),
              expect.stringContaining('Alacsony készlet'),
            ]),
          );
        } else {
          expect(merchantMessages).toHaveLength(0);
        }
      }
      expect(
        await dataSource
          .getRepository(Product)
          .findOneByOrFail({ id: product.id }),
      ).toMatchObject({ stock: 3 });
    } finally {
      await notices.delete({ store_id: shop.id });
      await dataSource.getRepository(AuditLog).delete({ storeId: shop.id });
      await shops.delete(shop.id);
      await users.delete([merchant.id, buyer.id]);
    }
  });

  it('deduplicates bulk recipients and preserves a tenant-scoped purchased-store list', async () => {
    const http = request(app.getHttpServer());
    const users = dataSource.getRepository(User);
    const stores = dataSource.getRepository(Store);
    const orders = dataSource.getRepository(Order);
    const notices = dataSource.getRepository(Notification);
    const key = randomUUID();
    const [admin, member, muted] = await users.save([
      {
        email: `bulk-admin-${key}@example.test`,
        password: 'unused',
        role: Role.ADMIN,
      },
      {
        email: `bulk-user-${key}@example.test`,
        password: 'unused',
        role: Role.USER,
      },
      {
        email: `bulk-owner-${key}@example.test`,
        password: 'unused',
        role: Role.STORE_OWNER,
        preferences: { store_new_order_alert: false },
      },
    ]);
    const [a, b] = await stores.save([
      { name: key, slug: key, owner },
      { name: `b-${key}`, slug: `b-${key}`, owner: muted },
    ]);
    await dataSource.getRepository(StoreMember).save([
      { store: a, user: owner },
      { store: a, user: member },
      { store: b, user: member },
    ]);
    await orders.save([
      { user_id: member.id, store_id: a.id, total: 500 },
      { user_id: member.id, store_id: a.id, total: 800 },
      { user_id: muted.id, store_id: b.id, total: 500 },
    ]);
    const jwt = app.get(JwtService);
    const actor = (user: User) => signFixtureSession(jwt, user);
    const multi = `Multi-${key}`;
    const direct = `Direct-${key}`;
    const alert = `Alert-${key}`;
    const broadcast = `Broadcast-${key}`;
    try {
      const purchased = await http
        .get('/user/purchased-stores')
        .auth(actor(member), { type: 'bearer' })
        .expect(200);
      expect(purchased.body).toEqual([
        { id: a.id, name: a.name, slug: a.slug },
      ]);
      await http
        .post('/notifications/send')
        .auth(actor(member), { type: 'bearer' })
        .send({ store_ids: [a.id], message: multi })
        .expect(403);
      await http
        .post('/notifications/send')
        .auth(actor(admin), { type: 'bearer' })
        .send({ store_ids: [a.id, a.id, b.id], message: multi })
        .expect(201)
        .expect({ success: true, count: 4 });
      const rows = await notices.findBy({ message: multi });
      expect(
        rows.map((row) => `${row.store_id}:${row.user_id}`).sort(),
      ).toEqual(
        [
          `${a.id}:${owner.id}`,
          `${a.id}:${member.id}`,
          `${b.id}:${muted.id}`,
          `${b.id}:${member.id}`,
        ].sort(),
      );
      await http
        .post('/notifications/send-users')
        .auth(actor(admin), { type: 'bearer' })
        .send({ user_ids: [member.id, member.id], message: direct })
        .expect(201)
        .expect({ success: true, count: 1 });
      await http
        .post('/notifications/broadcast')
        .auth(actor(admin), { type: 'bearer' })
        .send({ target: 'UNKNOWN', message: direct })
        .expect(400);
      await http
        .post('/notifications/broadcast')
        .auth(actor(admin), { type: 'bearer' })
        .send({ target: ['ALL'], message: direct })
        .expect(400);
      expect(await notices.countBy({ message: direct })).toBe(1);
      const audience = await users.findBy({ role: Role.USER });
      await http
        .post('/notifications/broadcast')
        .auth(actor(admin), { type: 'bearer' })
        .send({ target: 'CUSTOMERS', message: broadcast })
        .expect(201)
        .expect({ success: true, count: audience.length });
      expect(
        (await notices.findBy({ message: broadcast }))
          .map((row) => row.user_id)
          .sort(),
      ).toEqual(audience.map((user) => user.id).sort());
      const service = app.get(NotificationService);
      expect(await service.sendStoreAlert([a.id, a.id, b.id], alert)).toBe(1);
      expect(
        (await notices.findBy({ message: alert })).map((row) => row.user_id),
      ).toEqual([owner.id]);
    } finally {
      await notices.delete({ message: In([multi, direct, alert, broadcast]) });
      await stores.delete([a.id, b.id]);
      await users.delete([admin.id, member.id, muted.id]);
    }
  });

  it('edits a customer profile, changes its password and invalidates authorization on account deletion', async () => {
    const http = request(app.getHttpServer());
    const users = dataSource.getRepository(User);
    const account = await users.save({
      email: `profile-${randomUUID()}@example.test`,
      role: Role.USER,
      password: await bcrypt.hash(password, 4),
    });
    const legacyBlank = await users.save({
      email: `blank-${randomUUID()}@example.test`,
      username: '',
      password: 'unused',
    });
    const existingName = await users.save({
      email: `name-${randomUUID()}@example.test`,
      username: `taken-${randomUUID()}`,
      password: 'unused',
    });
    const jwt = app.get(JwtService);
    const oldToken = signFixtureSession(jwt, account);
    const path = `/user/${account.id}`;
    const change = (currentPassword: string, newPassword: string) =>
      http
        .patch('/user/change-password')
        .auth(oldToken, { type: 'bearer' })
        .send({ currentPassword, newPassword });
    try {
      await http
        .patch(path)
        .auth(token, { type: 'bearer' })
        .send({ phone: '21500' })
        .expect(403);
      await http
        .patch(path)
        .auth(oldToken, { type: 'bearer' })
        .send({ username: existingName.username })
        .expect(409);
      const modified = await http
        .patch(path)
        .auth(oldToken, { type: 'bearer' })
        .send({ username: '', phone: '21500' })
        .expect(200);
      expect(modified.body.username).toBeNull();
      expect(modified.body.phone).toBe('21500');
      expect(modified.body).not.toHaveProperty('password');
      await change('incorrect', 'Local-new-profile-password').expect(400);
      await change(password, 'Local-new-profile-password').expect(200);
      await http.get(path).auth(oldToken, { type: 'bearer' }).expect(401);
      const login = await http
        .post('/auth/login')
        .send({ email: account.email, password: 'Local-new-profile-password' })
        .expect(201);
      await http
        .get(path)
        .auth(login.body.access_token, { type: 'bearer' })
        .expect(200);
      await http
        .delete(path)
        .auth(login.body.access_token, { type: 'bearer' })
        .expect(200);
      await http
        .get(path)
        .auth(login.body.access_token, { type: 'bearer' })
        .expect(401);
    } finally {
      await dataSource
        .getRepository(LoginAuditLog)
        .delete({ attemptedEmail: account.email });
      await users.delete([account.id, legacyBlank.id, existingName.id]);
    }
  });

  it('persists order, coupon and review changes and deletes a fixture page and shop', async () => {
    const stores = dataSource.getRepository(Store);
    const users = dataSource.getRepository(User);
    const categories = dataSource.getRepository(Category);
    const products = dataSource.getRepository(Product);
    const orders = dataSource.getRepository(Order);
    const couponRepo = dataSource.getRepository(Coupon);
    const key = randomUUID();
    const shop = await stores.save({
      name: key,
      slug: key,
      owner,
      stripe_account_id: 'acct_synthetic_projection',
    });
    const buyer = await users.save({
      email: `journey-${key}@example.test`,
      role: Role.USER,
      password: 'unused',
    });
    const admin = await users.save({
      email: `moderation-${key}@example.test`,
      role: Role.ADMIN,
      password: 'unused',
    });
    const jwt = app.get(JwtService);
    const staffToken = signFixtureSession(jwt, buyer);
    const adminToken = signFixtureSession(jwt, admin);
    const category = await categories.save({
      store: shop,
      name: key,
      slug: key,
    });
    const product = await products.save({
      storeId: shop.id,
      categoryId: category.id,
      name: key,
      price: 500,
      stock: 2,
    });
    const order = await orders.save({
      store_id: shop.id,
      total: 500,
      status: 'PENDING',
      paymentMethod: 'cash',
    });
    const http = request(app.getHttpServer());
    const members = dataSource.getRepository(StoreMember);
    const role = await dataSource.getRepository(StoreRole).save({
      store: shop,
      name: 'Fixture manager',
      canManageOrders: true,
      canManageProducts: true,
    });
    const membership = await members.save({ store: shop, user: buyer, role });
    const foreignToken = signFixtureSession(jwt, foreignOwner);
    const bearer = { type: 'bearer' as const };
    try {
      const coupon = await http
        .post(`/coupon/store/${shop.id}`)
        .auth(token, { type: 'bearer' })
        .send({
          code: 'FIXTURE10',
          discountType: 'PERCENTAGE',
          discountValue: 5,
        })
        .expect(201);
      const couponPath = `/coupon/${coupon.body.id}`;
      const localList = `/coupon/store/${shop.id}`;
      const preview = {
        storeId: shop.id,
        code: 'FIXTURE10',
        items: [{ productId: product.id, quantity: 1, unitPrice: 1 }],
        subtotal: 1,
      };
      const discount = await http
        .post('/coupon/validate')
        .send(preview)
        .expect(201);
      expect(discount.body).toMatchObject({
        subtotal: 500,
        discountAmount: 25,
        finalTotal: 475,
      });
      await http
        .post('/coupon/validate')
        .send({ ...preview, items: [{ productId: product.id, quantity: -1 }] })
        .expect(400);
      await http.get(localList).expect(401);
      await http.get(localList).auth(foreignToken, bearer).expect(403);
      const delegateCoupons = await http
        .get(localList)
        .auth(staffToken, bearer)
        .expect(200);
      expect(delegateCoupons.body.map(({ id }: Coupon) => id)).toEqual([
        coupon.body.id,
      ]);
      const options = `/product/store/${shop.id}/options`;
      await http.get(options).expect(401);
      await http.get(options).auth(foreignToken, bearer).expect(403);
      await http
        .get(options)
        .auth(staffToken, bearer)
        .query({ search: key.slice(0, 8), limit: 1 })
        .expect(200)
        .expect(({ body }) =>
          expect(body).toEqual({
            items: [{ id: product.id, name: key }],
            total: 1,
            page: 1,
            limit: 1,
          }),
        );
      await http
        .get(options)
        .auth(adminToken, bearer)
        .query({ page: 2, limit: 1 })
        .expect(200)
        .expect(({ body }) =>
          expect(body).toEqual({ items: [], total: 1, page: 2, limit: 1 }),
        );
      await http
        .get(options)
        .auth(token, bearer)
        .query({ search: '%_' })
        .expect(200)
        .expect(({ body }) => expect(body.items).toEqual([]));
      await http
        .get(options)
        .auth(token, bearer)
        .query({ limit: 101 })
        .expect(400);
      await http.get('/coupon/admin/all').auth(token, bearer).expect(403);
      const adminCoupons = await http
        .get('/coupon/admin/all')
        .auth(adminToken, bearer)
        .query({ storeId: shop.id })
        .expect(200);
      expect(adminCoupons.body).toHaveLength(1);
      expect(adminCoupons.body[0].store).toEqual({
        id: shop.id,
        name: shop.name,
        slug: shop.slug,
      });
      await http
        .get('/coupon/admin/all')
        .auth(adminToken, bearer)
        .query({ storeId: 'invalid' })
        .expect(400);
      await members.delete(membership.id);
      await http.get(localList).auth(staffToken, bearer).expect(403);
      await http.get(options).auth(staffToken, bearer).expect(403);
      await http
        .patch(couponPath)
        .query({ storeId: shop.id })
        .auth(staffToken, { type: 'bearer' })
        .send({ discountValue: 8 })
        .expect(403);
      await http
        .patch(couponPath)
        .query({ storeId: shop.id })
        .auth(token, { type: 'bearer' })
        .send({ discountValue: 8 })
        .expect(200);
      expect(
        Number(
          (await couponRepo.findOneByOrFail({ id: coupon.body.id }))
            .discountValue,
        ),
      ).toBe(8);
      await http
        .delete(couponPath)
        .query({ storeId: shop.id })
        .auth(token, { type: 'bearer' })
        .expect(200);

      await http
        .patch(`/order/${order.id}`)
        .query({ storeId: shop.id })
        .auth(token, { type: 'bearer' })
        .send({ status: 'PROCESSING' })
        .expect(200);
      expect((await orders.findOneByOrFail({ id: order.id })).status).toBe(
        'PROCESSING',
      );

      const review = await http
        .post(`/reviews/product/${product.id}`)
        .auth(staffToken, { type: 'bearer' })
        .send({ rating: 4, comment: 'Synthetic review' })
        .expect(201);
      const reviewPath = `/reviews/${review.body.id}`;
      await http
        .patch(reviewPath)
        .auth(foreignToken, bearer)
        .send({ rating: 5 })
        .expect(403);
      await http
        .patch(reviewPath)
        .auth(staffToken, bearer)
        .send({ rating: 5 })
        .expect(200);
      await http
        .post(reviewPath + '/reply')
        .auth(staffToken, { type: 'bearer' })
        .send({ reply: 'Fixture' })
        .expect(403);
      await http
        .post(reviewPath + '/reply')
        .auth(token, { type: 'bearer' })
        .send({ reply: 'Fixture' })
        .expect(201);
      await http
        .post(reviewPath + '/flag')
        .auth(token, { type: 'bearer' })
        .send({ reason: 'Synthetic review' })
        .expect(201);
      const publicReviews = await http
        .get(`/reviews/product/${product.id}`)
        .expect(200);
      expect(publicReviews.body).toHaveLength(1);
      expect(publicReviews.body[0]).toMatchObject({
        id: review.body.id,
        rating: 5,
        storeReply: 'Fixture',
      });
      for (const field of [
        'user',
        'userId',
        'flagReason',
        'flaggedByUserId',
        'isFlagged',
        'storeReplyByUserId',
      ]) {
        expect(publicReviews.body[0]).not.toHaveProperty(field);
      }
      await http
        .get(`/reviews/store/${shop.id}`)
        .auth(foreignToken, bearer)
        .expect(403);
      const storeReviews = await http
        .get(`/reviews/store/${shop.id}`)
        .auth(token, bearer)
        .expect(200);
      const reviewsPath = `/reviews/store/${shop.id}`;
      const pagedReviews = await http
        .get(reviewsPath)
        .query({ page: 1, limit: 1 })
        .auth(token, bearer)
        .expect(200);
      expect(pagedReviews.body).toEqual({
        items: storeReviews.body,
        total: 1,
        page: 1,
        limit: 1,
      });
      await http
        .get(reviewsPath)
        .query({ page: 2, limit: 1 })
        .auth(token, bearer)
        .expect(200)
        .expect({ items: [], total: 1, page: 2, limit: 1 });
      await http
        .get(reviewsPath)
        .query({ page: 1, storeId: foreignStore.id })
        .auth(foreignToken, bearer)
        .expect(403);
      await http
        .get('/reviews/admin/all')
        .query({ page: 1, storeId: shop.id, onlyFlagged: 'true' })
        .auth(adminToken, bearer)
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            total: 1,
            items: [expect.objectContaining({ storeId: shop.id })],
          }),
        );

      expect(storeReviews.body[0]).toMatchObject({
        id: review.body.id,
        isFlagged: true,
        flagReason: 'Synthetic review',
      });
      await http.get('/reviews/admin/all').auth(token, bearer).expect(403);
      await http
        .get('/reviews/admin/all')
        .auth(adminToken, bearer)
        .query({ storeId: 'invalid' })
        .expect(400);
      await http
        .get('/reviews/admin/all')
        .auth(adminToken, bearer)
        .query({ onlyFlagged: 'invalid' })
        .expect(400);
      const adminReviews = await http
        .get('/reviews/admin/all')
        .auth(adminToken, bearer)
        .query({ storeId: shop.id, onlyFlagged: true })
        .expect(200);
      expect(adminReviews.headers['cache-control']).toBe('no-store');
      expect(adminReviews.body.map(({ id }: { id: string }) => id)).toEqual([
        review.body.id,
      ]);
      expect(adminReviews.body[0]).not.toHaveProperty('user');
      await http
        .post(reviewPath + '/resolve-flag')
        .auth(token, { type: 'bearer' })
        .send({ deleteReview: false })
        .expect(403);
      await http
        .post(reviewPath + '/resolve-flag')
        .auth(adminToken, { type: 'bearer' })
        .send({ deleteReview: false })
        .expect(201);
      await http
        .delete(reviewPath)
        .auth(staffToken, { type: 'bearer' })
        .expect(200);
      const insertedProduct = {
        categoryName: category.name,
        name: 'Numeric bounds',
        price: 200,
        stock: 1,
      };
      const insertPath = `/product/store/${shop.id}`;
      await http
        .post(insertPath)
        .auth(foreignToken, bearer)
        .send(insertedProduct)
        .expect(403);
      for (const rejected of [
        { price: -1 },
        { price: 100_000_000 },
        { stock: -1 },
        { weight: 100_000 },
      ]) {
        await http
          .post(insertPath)
          .auth(token, bearer)
          .send({ ...insertedProduct, ...rejected })
          .expect(400);
      }
      const createdProduct = await http
        .post(insertPath)
        .auth(token, bearer)
        .send(insertedProduct)
        .expect(201);
      await http
        .delete(`/product/${createdProduct.body.id}`)
        .auth(token, bearer)
        .query({ storeId: shop.id })
        .expect(200);
      const deleteProduct = `/product/${product.id}`;
      await http
        .delete('/product/invalid')
        .auth(token, bearer)
        .query({ storeId: shop.id })
        .expect(400);
      await http
        .delete(deleteProduct)
        .auth(staffToken, bearer)
        .query({ storeId: shop.id })
        .expect(403);
      await http
        .delete(deleteProduct)
        .auth(foreignToken, bearer)
        .query({ storeId: foreignStore.id })
        .expect(403);
      expect(await products.existsBy({ id: product.id })).toBe(true);
      await members.save({ store: shop, user: buyer, role });
      await http
        .delete(deleteProduct)
        .auth(staffToken, bearer)
        .query({ storeId: shop.id })
        .expect(200);
      expect(await products.existsBy({ id: product.id })).toBe(false);

      const page = await http
        .post('/page')
        .auth(token, { type: 'bearer' })
        .send({ storeId: shop.id, slug: key, title: 'Temporary page' })
        .expect(201);
      await http.get('/page').expect(401);
      await http
        .get('/page')
        .auth(adminToken, bearer)
        .query({ storeId: 'invalid' })
        .expect(400);
      const ownerPages = await http
        .get('/page')
        .auth(token, bearer)
        .query({ storeId: shop.id })
        .expect(200);
      expect(ownerPages.body.map(({ id }: Page) => id)).toEqual([page.body.id]);
      await http
        .get('/page')
        .auth(foreignToken, bearer)
        .query({ storeId: shop.id })
        .expect(200)
        .expect([]);
      await http.get('/component').auth(token, bearer).expect(403);
      await http.get('/component').auth(adminToken, bearer).expect(200);
      await http
        .delete(`/page/${page.body.id}`)
        .auth(staffToken, { type: 'bearer' })
        .expect(403);
      await http
        .delete(`/page/${page.body.id}`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(
        await dataSource.getRepository(Page).existsBy({ id: page.body.id }),
      ).toBe(false);
      await http
        .delete(`/store/${shop.id}`)
        .auth(staffToken, { type: 'bearer' })
        .expect(403);
      await http
        .delete(`/store/${shop.id}`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(await stores.existsBy({ id: shop.id })).toBe(false);
    } finally {
      await dataSource.getRepository(AuditLog).delete({ storeId: shop.id });
      await products.delete(product.id);
      await stores.delete(shop.id);
      await users.delete([buyer.id, admin.id]);
    }
  });

  it('uses a single-use reset token and revokes older authentication', async () => {
    const routed = await request(app.getHttpServer())
      .post('/auth/password-reset/request')
      .send({ email: 'absent-account@example.test' })
      .expect(202);
    expect(routed.body).toEqual({ accepted: true });
    const service = app.get(PasswordResetService);
    await service.request(owner.email);
    expect(sendPasswordReset).toHaveBeenCalledTimes(1);
    const url = new URL(sendPasswordReset.mock.calls[0][1]);
    const resetToken = new URLSearchParams(url.hash.slice(1)).get('token');
    expect(resetToken).toMatch(/^[a-f0-9]{64}$/);
    const inputs = ['Local-replacement-one', 'Local-replacement-two'].map(
      (replacement) => ({ token: resetToken, password: replacement }),
    );
    const users = dataSource.getRepository(User);
    const before = await users.findOneOrFail({
      where: { id: owner.id },
      select: { id: true, passwordVersion: true },
    });
    const blocker = dataSource.createQueryRunner();
    await blocker.connect();
    let pending: Promise<{ status: number }[]> | undefined;
    let winner: number;
    try {
      await blocker.startTransaction();
      await blocker.manager.findOneOrFail(User, {
        where: { id: owner.id },
        lock: { mode: 'pessimistic_write' },
      });
      const [{ pid }] = await blocker.query('SELECT pg_backend_pid() AS pid');
      pending = Promise.all(
        inputs.map((input) =>
          request(app.getHttpServer())
            .post('/auth/password-reset/confirm')
            .send(input),
        ),
      );
      void pending.catch(() => undefined);
      const deadline = Date.now() + 4000;
      let waiting = 0;
      while (waiting < 2 && Date.now() < deadline) {
        const [state] = await dataSource.query(
          `WITH RECURSIVE blocked(pid) AS (
             SELECT $1::int
             UNION
             SELECT activity.pid FROM pg_stat_activity AS activity
               JOIN blocked ON blocked.pid = ANY(pg_blocking_pids(activity.pid))
             WHERE activity.datname = current_database() AND activity.wait_event_type = 'Lock'
           ) SELECT COUNT(*)::int - 1 AS count FROM blocked`,
          [pid],
        );
        waiting = state.count;
        if (waiting < 2)
          await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(waiting).toBe(2);
      await blocker.rollbackTransaction();
      const results = await pending;
      expect(results.map((response) => response.status).sort()).toEqual([
        200, 400,
      ]);
      winner = results.findIndex((response) => response.status === 200);
    } finally {
      if (blocker.isTransactionActive) await blocker.rollbackTransaction();
      await pending?.catch(() => undefined);
      await blocker.release();
    }
    const saved = await users.findOneOrFail({
      where: { id: owner.id },
      select: {
        id: true,
        passwordVersion: true,
        password: true,
        passwordResetHash: true,
        passwordResetExpiresAt: true,
      },
    });
    expect(saved.passwordVersion).toBe(before.passwordVersion + 1);
    expect(saved.passwordResetHash).toBeNull();
    expect(saved.passwordResetExpiresAt).toBeNull();
    if (!saved.password) throw new Error('Missing replacement password hash');
    expect(
      await bcrypt.compare(inputs[1 - winner].password, saved.password),
    ).toBe(false);
    await request(app.getHttpServer())
      .get('/store/my-stores')
      .auth(token, { type: 'bearer' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: owner.email, password })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: owner.email, password: inputs[winner].password })
      .expect(201);
  });
});
