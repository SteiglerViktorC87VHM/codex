import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { StripeController } from './stripe.controller';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';

// Real controller + installed-plugin service, no network/real DB. The new entity
// is deliberately not imported so this exact suite runs on the pre-fix source.
describe('Stripe Connect tenant binding (real controller/service; simulated persistence and Stripe)', () => {
  const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const owner = '11111111-1111-4111-8111-111111111111',
    other = '22222222-2222-4222-8222-222222222222';
  const pid = '33333333-3333-4333-8333-333333333333',
    iid = '44444444-4444-4444-8444-444444444444';
  const aid = '55555555-5555-4555-8555-555555555555';
  const state = 'a'.repeat(64),
    hash = (v: string) => createHash('sha256').update(v).digest('hex');
  const actor = { userId: owner, role: 'store_owner' };
  const oldEnv = {
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    FRONTEND_URL: process.env.FRONTEND_URL,
    BACKEND_URL: process.env.BACKEND_URL,
  };
  let c: any,
    svc: any,
    attempt: any,
    install: any,
    plugin: any,
    stores: any,
    users: any,
    remote: any,
    permission: boolean;
  let failCommit: boolean,
    failUpdate: boolean,
    affected: number,
    queue: Promise<any>;
  let httpApp: any, httpController: any, httpJwt: any;
  const createAccount = jest.fn(),
    retrieve = jest.fn(),
    createLink = jest.fn(),
    upsert = jest.fn(),
    redirect = jest.fn();
  const team = { validateStoreAccess: jest.fn() };
  const manager: any = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };
  const ds: any = { manager, transaction: jest.fn() };
  const repo: any = {
    manager: { findOne: jest.fn(), query: jest.fn() },
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };
  const notification = { sendToStores: jest.fn() },
    audit = { record: jest.fn() },
    storeService = { findOne: jest.fn() };
  // Jest runs in a VM realm. Native structuredClone can return host-realm
  // Dates, unlike TypeORM values constructed in the application's realm.
  const clone = (v: any): any => {
    if (v === null || typeof v !== 'object') return v;
    if (Object.prototype.toString.call(v) === '[object Date]')
      return new Date(v.getTime());
    if (Array.isArray(v)) return v.map(clone);
    return Object.fromEntries(
      Object.entries(v).map(([key, value]) => [key, clone(value)]),
    );
  };
  const match = (r: any, w: any) =>
    r && Object.entries(w).every(([k, v]) => r[k] === v);
  const seed = (patch: any = {}) => {
    attempt = {
      storeId: a,
      actorId: owner,
      installationId: iid,
      attemptId: aid,
      accountId: 'acct_Original',
      stateHash: hash(state),
      expiresAt: new Date(Date.now() + 60000),
      completedAt: null,
      ...patch,
    };
    remote = {
      id: 'acct_Original',
      type: 'standard',
      details_submitted: true,
      payouts_enabled: true,
      capabilities: { transfers: 'active' },
      metadata: { platform_store_id: a, platform_connect_attempt: aid },
    };
  };
  const connect = (store: any = a, user: any = actor) =>
    c.connectStripe(store, { user });
  const callback = (token: any = state, store?: any, account?: any) =>
    c.handleStripeCallback(store, account, { redirect }, token);
  const noRemote = () => {
    expect(createAccount).not.toHaveBeenCalled();
    expect(createLink).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
  };
  const notBound = () => {
    expect(install.config.destinationAccountId).toBeUndefined();
    expect(upsert).not.toHaveBeenCalled();
    expect(attempt?.completedAt ?? null).toBeNull();
  };
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.STRIPE_SECRET_KEY = 'sk_test_fixture';
    process.env.FRONTEND_URL = 'http://localhost:3001';
    process.env.BACKEND_URL = 'http://localhost:3000';
    attempt = null;
    permission = true;
    failCommit = false;
    failUpdate = false;
    affected = 1;
    queue = Promise.resolve();
    plugin = {
      id: pid,
      identifier: 'stripe-payment',
      category: 'payment',
      is_active: true,
      is_archived: false,
    };
    install = {
      id: iid,
      store_id: a,
      plugin_id: pid,
      enabled: true,
      config: { mode: 'keep' },
      plugin,
      store: { id: a, owner: { id: owner } },
    };
    stores = {
      [a]: { id: a, stripe_account_id: null },
      [b]: { id: b, stripe_account_id: null },
    };
    users = {
      [owner]: { id: owner, role: 'store_owner' },
      [other]: { id: other, role: 'user' },
    };
    remote = {
      id: 'acct_Created',
      type: 'standard',
      details_submitted: true,
      payouts_enabled: true,
      capabilities: { transfers: 'active' },
      metadata: {},
    };
    createAccount.mockResolvedValue({ id: 'acct_Created' });
    retrieve.mockImplementation(async () => clone(remote));
    createLink.mockResolvedValue({
      url: 'https://connect.stripe.com/setup/test',
    });
    redirect.mockImplementation((url: any) => url);
    team.validateStoreAccess.mockImplementation(
      async (s: any, u: any, p: any) =>
        permission &&
        p === 'canManagePlugins' &&
        s === a &&
        (u.userId === owner || u.role === 'admin'),
    );
    manager.findOne.mockImplementation(async (e: any, o: any) => {
      const w = o.where;
      switch (e.name) {
        case 'Store':
          return clone(stores[w.id] ?? null);
        case 'User':
          return clone(users[w.id] ?? null);
        case 'Plugin':
          return match(plugin, w) ? clone(plugin) : null;
        case 'InstalledPlugin':
          return match(install, w) ? clone(install) : null;
        case 'StripeConnectAttempt':
          return match(attempt, w) ? clone(attempt) : null;
        default:
          throw new Error('unknown entity ' + e.name);
      }
    });
    manager.find.mockImplementation(async (e: any, o: any) =>
      e.name === 'InstalledPlugin' && match(install, o.where)
        ? [clone(install)]
        : [],
    );
    manager.create.mockImplementation((_: any, v: any) => clone(v));
    manager.save.mockImplementation(async (e: any, v: any) => {
      if (e.name !== 'StripeConnectAttempt') throw new Error('unexpected save');
      attempt = clone(v);
      return clone(v);
    });
    manager.update.mockImplementation(async (e: any, w: any, v: any) => {
      if (failUpdate) throw new Error('write failed');
      if (e.name !== 'InstalledPlugin' || !match(install, w))
        return { affected: 0 };
      if (affected === 1) Object.assign(install, clone(v));
      return { affected };
    });
    ds.transaction.mockImplementation((fn: any) => {
      const work = queue.then(async () => {
        const before = clone({ attempt, install });
        try {
          const r = await fn(manager);
          if (failCommit) throw new Error('commit failed');
          return r;
        } catch (e) {
          attempt = before.attempt;
          install = before.install;
          throw e;
        }
      });
      queue = work.catch(() => {});
      return work;
    });
    upsert.mockImplementation(async (s: any, _p: any, config: any) => {
      if (s === a) install.config = config;
      return {};
    });
    c = new (StripeController as any)({ upsertSystemPlugin: upsert }, ds, team);
    c.stripe = {
      accounts: { create: createAccount, retrieve },
      accountLinks: { create: createLink },
    };
    repo.manager.findOne.mockImplementation(async (entity: any, opts: any) =>
      entity.name === 'Store'
        ? clone(stores[opts.where.id] ?? null)
        : clone(install.plugin),
    );
    repo.manager.getRepository = () => repo;
    repo.manager.transaction = async (fn: any) => fn(repo.manager);
    repo.findOne.mockImplementation(async (o: any) =>
      o.where.id ? clone(install) : null,
    );
    repo.create.mockImplementation((v: any) => v);
    repo.save.mockImplementation(async (v: any) => ({ ...v, id: v.id ?? iid }));
    repo.update.mockImplementation(async (w: any, v: any) => {
      if (!match(install, w)) return { affected: 0 };
      Object.assign(install, clone(v));
      return { affected: 1 };
    });
    storeService.findOne.mockImplementation(async (s: any) => stores[s]);
    notification.sendToStores.mockResolvedValue(undefined);
    audit.record.mockResolvedValue(undefined);
    svc = new InstalledPluginService(
      repo,
      storeService as any,
      notification as any,
      audit as any,
      team as any,
    );
  });
  async function http() {
    if (!httpApp) {
      const { Test } = require('@nestjs/testing');
      const { JwtModule, JwtService } = require('@nestjs/jwt');
      const { PassportModule, PassportStrategy } = require('@nestjs/passport');
      const { Strategy, ExtractJwt } = require('passport-jwt');
      const { JwtAuthGuard } = require('../auth/guards/jwt-auth.guard');
      const { JwtStrategy } = require('../auth/strategies/jwt.strategy');
      const { DataSource } = require('typeorm');
      const {
        StoreAccessService,
      } = require('../store-team/store-access.service');
      const secret = 'isolated-stripe-connect-fixture-secret-not-production';
      class HttpJwt extends PassportStrategy(Strategy, 'jwt') {
        constructor() {
          super({
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            secretOrKey: secret,
            algorithms: ['HS256'],
            ignoreExpiration: false,
          });
        }
        validate(payload: any) {
          return JwtStrategy.prototype.validate(payload);
        }
      }
      const mod = await Test.createTestingModule({
        imports: [
          PassportModule,
          JwtModule.register({ secret, signOptions: { expiresIn: '1h' } }),
        ],
        controllers: [StripeController],
        providers: [
          HttpJwt,
          JwtAuthGuard,
          {
            provide: InstalledPluginService,
            useValue: { upsertSystemPlugin: upsert },
          },
          { provide: DataSource, useValue: ds },
          { provide: StoreAccessService, useValue: team },
        ],
      }).compile();
      httpApp = mod.createNestApplication();
      await httpApp.init();
      httpController = mod.get(StripeController);
      httpJwt = mod.get(JwtService);
    }
    httpController.stripe = c.stripe;
    return {
      api: () => require('supertest')(httpApp.getHttpServer()),
      token: (u: any = actor, options: any = {}) =>
        `Bearer ${httpJwt.sign({ sub: u.userId, role: u.role }, options)}`,
    };
  }
  afterAll(async () => {
    if (httpApp) await httpApp.close();
    for (const [k, v] of Object.entries(oldEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  it('SC-01 foreign store cannot create a Stripe account', async () => {
    await expect(connect(b)).rejects.toBeInstanceOf(ForbiddenException);
    noRemote();
  });
  it.each([undefined, null, 'bad'])(
    'SC-02 invalid store %p rejected before provider',
    async (v) => {
      await expect(c.connectStripe(v, { user: actor })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noRemote();
    },
  );
  it.each([{}, { role: ['admin'], userId: owner }, { role: 'admin' }])(
    'SC-03 malformed actor %p denied',
    async (v) => {
      await expect(connect(a, v)).rejects.toBeInstanceOf(ForbiddenException);
      noRemote();
    },
  );
  it('SC-04 missing current user denied', async () => {
    delete users[owner];
    await expect(connect()).rejects.toBeInstanceOf(ForbiddenException);
    noRemote();
  });
  it('SC-05 current permission false cannot create remote account', async () => {
    permission = false;
    await expect(connect()).rejects.toBeInstanceOf(ForbiddenException);
    noRemote();
  });
  it('SC-06 stale admin JWT role cannot override current DB role', async () => {
    await expect(
      connect(a, { userId: other, role: 'admin' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    noRemote();
  });
  it('SC-07 authorized start stores hash and server-created account, never caller IDs in return URL', async () => {
    const r = await connect();
    expect(r.url).toBe('https://connect.stripe.com/setup/test');
    const url = new URL(createLink.mock.calls[0][0].return_url);
    const token = url.searchParams.get('state')!;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(url.searchParams.has('storeId')).toBe(false);
    expect(url.searchParams.has('accountId')).toBe(false);
    expect(attempt).toMatchObject({
      storeId: a,
      actorId: owner,
      installationId: iid,
      accountId: 'acct_Created',
      stateHash: hash(token),
      completedAt: null,
    });
    expect(JSON.stringify(attempt)).not.toContain(token);
    expect(createAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'standard',
        metadata: {
          platform_store_id: a,
          platform_connect_attempt: attempt.attemptId,
        },
      }),
      { idempotencyKey: `store-stripe-connect:v1:${attempt.attemptId}` },
    );
  });
  it('SC-08 refresh retains account and invalidates previous state', async () => {
    await connect();
    const old = clone(attempt);
    await connect();
    expect(createAccount).toHaveBeenCalledTimes(1);
    expect(attempt.accountId).toBe(old.accountId);
    expect(attempt.stateHash).not.toBe(old.stateHash);
    expect(attempt.attemptId).toBe(old.attemptId);
  });
  it.each([{ is_active: false }, { is_archived: true }, { category: 'other' }])(
    'SC-09 unavailable catalog %p denies onboarding',
    async (v) => {
      Object.assign(plugin, v);
      await expect(connect()).rejects.toBeInstanceOf(ConflictException);
      noRemote();
    },
  );
  it('SC-10 disabled installation cannot connect', async () => {
    install.enabled = false;
    await expect(connect()).rejects.toBeInstanceOf(ConflictException);
    noRemote();
  });
  it('SC-11 existing destination cannot be replaced', async () => {
    install.config.destinationAccountId = 'acct_Existing';
    await expect(connect()).rejects.toBeInstanceOf(ConflictException);
    noRemote();
  });
  it('SC-12 existing legacy callback cannot bind arbitrary caller supplied IDs', async () => {
    seed();
    await expect(
      c.handleStripeCallback(a, 'acct_Original', { redirect }, undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    noRemote();
    notBound();
  });
  it.each([null, 'bad', 'b'.repeat(64), ['a'.repeat(64)]])(
    'SC-13 invalid or unknown state %p rejected',
    async (v) => {
      seed();
      await expect(callback(v)).rejects.toBeInstanceOf(BadRequestException);
      noRemote();
      notBound();
    },
  );
  it('SC-14 expired state rejected before remote call', async () => {
    seed({ expiresAt: new Date(0) });
    await expect(callback()).rejects.toBeInstanceOf(BadRequestException);
    noRemote();
    notBound();
  });
  it('SC-15 replay of completed state rejected before remote call', async () => {
    seed({ completedAt: new Date() });
    await expect(callback()).rejects.toBeInstanceOf(BadRequestException);
    noRemote();
  });
  it('SC-16 revoked permission before callback blocks association', async () => {
    seed();
    permission = false;
    await expect(callback()).rejects.toBeInstanceOf(ForbiddenException);
    noRemote();
    notBound();
  });
  it.each([
    { id: 'acct_Other' },
    { deleted: true },
    { metadata: { platform_store_id: b, platform_connect_attempt: aid } },
    { metadata: { platform_store_id: a, platform_connect_attempt: 'wrong' } },
  ])('SC-17 mismatched remote account %p rejected', async (v) => {
    seed();
    Object.assign(remote, v);
    await expect(callback()).rejects.toBeInstanceOf(BadRequestException);
    notBound();
  });
  it.each([
    { details_submitted: false },
    { capabilities: { transfers: 'pending' } },
    { payouts_enabled: false },
  ])('SC-18 incomplete remote readiness %p cannot bind', async (v) => {
    seed();
    Object.assign(remote, v);
    await callback();
    notBound();
    expect(redirect).toHaveBeenCalledWith(
      `http://localhost:3001/stores/${a}/plugins?stripe=incomplete`,
    );
  });
  it('SC-19 verified callback saves config and consumes state atomically', async () => {
    seed();
    await callback();
    expect(install.config).toEqual({
      mode: 'keep',
      destinationAccountId: 'acct_Original',
    });
    expect(attempt.completedAt).toBeInstanceOf(Date);
    expect(retrieve).toHaveBeenCalledWith('acct_Original');
    expect(upsert).not.toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith(
      `http://localhost:3001/stores/${a}/plugins?stripe=success`,
    );
  });
  it('SC-20 replacement installation cannot consume old state', async () => {
    seed();
    install.id = '66666666-6666-4666-8666-666666666666';
    await expect(callback()).rejects.toBeInstanceOf(ConflictException);
    notBound();
  });
  it('SC-21 permission revoked during provider call blocks final commit', async () => {
    seed();
    retrieve.mockImplementation(async () => {
      permission = false;
      return remote;
    });
    await expect(callback()).rejects.toBeInstanceOf(ForbiddenException);
    notBound();
  });
  it('SC-22 failed commit rolls back binding and state', async () => {
    seed();
    failCommit = true;
    await expect(callback()).rejects.toThrow('commit failed');
    notBound();
    expect(redirect).not.toHaveBeenCalled();
  });
  it('SC-23 unexpected affected row count rolls back state', async () => {
    seed();
    affected = 0;
    await expect(callback()).rejects.toBeInstanceOf(ConflictException);
    notBound();
  });
  it('SC-24 parallel callbacks commit at most once', async () => {
    seed();
    const r = await Promise.allSettled([callback(), callback()]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(install.config.destinationAccountId).toBe('acct_Original');
    expect(attempt.completedAt).toBeInstanceOf(Date);
    expect(redirect).toHaveBeenCalledTimes(1);
  });
  it('SC-25 provider failure is sanitized and leaves state unconsumed', async () => {
    seed();
    retrieve.mockRejectedValue(new Error('private provider payload'));
    await expect(callback()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    notBound();
  });
  it('SC-26 invalid configured redirect fails before account creation', async () => {
    process.env.FRONTEND_URL = 'https://user:pass@example.invalid';
    await expect(connect()).rejects.toBeInstanceOf(ServiceUnavailableException);
    noRemote();
  });
  it('SC-27 untrusted provider redirect rejected', async () => {
    createLink.mockResolvedValue({ url: 'https://example.invalid/steal' });
    await expect(connect()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('SC-28 management create cannot set reserved destination', async () => {
    await expect(
      svc.create(
        {
          store_id: a,
          plugin_id: pid,
          config: { destinationAccountId: 'acct_Other' },
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('SC-29 management update cannot replace destination', async () => {
    install.config.destinationAccountId = 'acct_Original';
    await expect(
      svc.update(
        iid,
        { config: { destinationAccountId: 'acct_Other' } },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('SC-30 management update cannot erase verified destination', async () => {
    install.config.destinationAccountId = 'acct_Original';
    await expect(svc.update(iid, { config: {} }, actor)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('SC-31 enable toggle touches only enabled, not stale Stripe config', async () => {
    install.config.destinationAccountId = 'acct_Original';
    expect((await svc.update(iid, { enabled: false }, actor)).enabled).toBe(
      false,
    );
    expect(repo.update).toHaveBeenCalledWith(
      { id: iid, store_id: a, plugin_id: pid },
      { enabled: false },
    );
    expect(repo.save).not.toHaveBeenCalled();
    expect(install.config.destinationAccountId).toBe('acct_Original');
  });
  it('SC-32 generic system upsert cannot bind Stripe', async () => {
    await expect(
      svc.upsertSystemPlugin(a, 'stripe-payment', {
        destinationAccountId: 'acct_Other',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });
  it('SC-33 ordinary plugin create remains compatible', async () => {
    plugin.identifier = 'other';
    install.plugin.identifier = 'other';
    expect(
      await svc.create(
        { store_id: a, plugin_id: pid, config: { mode: 'new' } },
        actor,
      ),
    ).toMatchObject({ store_id: a, plugin_id: pid, config: { mode: 'new' } });
  });
  it('SC-34 ordinary plugin configuration remains editable', async () => {
    install.plugin.identifier = 'other';
    plugin.identifier = 'other';
    expect(
      await svc.update(iid, { config: { mode: 'new' } }, actor),
    ).toMatchObject({ config: { mode: 'new' } });
  });
  it('SC-35 full start and callback use the same stored binding', async () => {
    await connect();
    const token = new URL(
      createLink.mock.calls[0][0].return_url,
    ).searchParams.get('state');
    remote.metadata = {
      platform_store_id: a,
      platform_connect_attempt: attempt.attemptId,
    };
    await callback(token);
    expect(install.config.destinationAccountId).toBe('acct_Created');
    expect(attempt.completedAt).toBeInstanceOf(Date);
  });
  it.each([0, 2])(
    'SC-36 missing or duplicate installations (%p) reject onboarding',
    async (n) => {
      manager.find.mockResolvedValue(
        Array.from({ length: n }, () => clone(install)),
      );
      await expect(connect()).rejects.toBeInstanceOf(ConflictException);
      noRemote();
    },
  );
  it('SC-37 rotated callback state cannot finish onboarding', async () => {
    await connect();
    const old = new URL(
      createLink.mock.calls[0][0].return_url,
    ).searchParams.get('state');
    await connect();
    await expect(callback(old)).rejects.toBeInstanceOf(BadRequestException);
    expect(retrieve).not.toHaveBeenCalled();
    notBound();
  });
  it('SC-38 catalog deactivation during provider call blocks commit', async () => {
    seed();
    retrieve.mockImplementation(async () => {
      plugin.is_active = false;
      return remote;
    });
    await expect(callback()).rejects.toBeInstanceOf(ConflictException);
    notBound();
  });
  it('SC-39 failed link generation can retry using the same account', async () => {
    createLink.mockRejectedValue(new Error('link failure'));
    await expect(connect()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(attempt.accountId).toBe('acct_Created');
    const first = attempt.attemptId;
    createLink.mockResolvedValue({
      url: 'https://connect.stripe.com/setup/test',
    });
    await connect();
    expect(attempt.attemptId).toBe(first);
    expect(createAccount).toHaveBeenCalledTimes(1);
  });
  it('SC-40 account configured while onboarding is pending cannot be overwritten', async () => {
    seed();
    retrieve.mockImplementation(async () => {
      install.config.destinationAccountId = 'acct_Existing';
      return remote;
    });
    await expect(callback()).rejects.toBeInstanceOf(ConflictException);
    expect(install.config.destinationAccountId).toBe('acct_Existing');
    expect(attempt.completedAt).toBeNull();
  });
  it('SC-41 a different authorized actor cannot replace a live attempt', async () => {
    seed();
    users[other].role = 'admin';
    await expect(
      connect(a, { userId: other, role: 'admin' }),
    ).rejects.toBeInstanceOf(ConflictException);
    noRemote();
    expect(attempt.actorId).toBe(owner);
  });
  it('SC-42 provider write failure leaves association unconsumed', async () => {
    seed();
    failUpdate = true;
    await expect(callback()).rejects.toThrow('write failed');
    notBound();
    expect(redirect).not.toHaveBeenCalled();
  });
  it('SC-H01 HTTP connect requires JWT', async () => {
    const { api } = await http();
    await api().get(`/stripe/connect?storeId=${a}`).expect(401);
    noRemote();
  });
  it('SC-H02 HTTP connect denies foreign store', async () => {
    const { api, token } = await http();
    await api()
      .get(`/stripe/connect?storeId=${b}`)
      .set('Authorization', token())
      .expect(403);
    noRemote();
  });
  it('SC-H03 HTTP connect preserves JSON response and no-store', async () => {
    const { api, token } = await http();
    const r = await api()
      .get(`/stripe/connect?storeId=${a}`)
      .set('Authorization', token())
      .expect(200);
    expect(r.body.url).toBe('https://connect.stripe.com/setup/test');
    expect(r.headers['cache-control']).toContain('no-store');
  });
  it('SC-H04 unauthenticated legacy callback IDs are rejected', async () => {
    seed();
    const { api } = await http();
    await api()
      .get(`/stripe/callback?storeId=${a}&accountId=acct_Original`)
      .expect(400);
    noRemote();
    notBound();
  });
  it('SC-H05 HTTP callback rejects missing state', async () => {
    const { api } = await http();
    await api().get('/stripe/callback').expect(400);
    noRemote();
  });
  it('SC-H06 valid public callback redirects to actual frontend without leaking state', async () => {
    seed();
    const { api } = await http();
    const r = await api().get(`/stripe/callback?state=${state}`).expect(302);
    expect(r.headers.location).toBe(
      `http://localhost:3001/stores/${a}/plugins?stripe=success`,
    );
    expect(r.headers['cache-control']).toContain('no-store');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(attempt.completedAt).toBeInstanceOf(Date);
  });
  it('SC-H07 expired or forged JWT cannot start account creation', async () => {
    const { api, token } = await http();
    await api()
      .get(`/stripe/connect?storeId=${a}`)
      .set('Authorization', token(actor, { expiresIn: -60 }))
      .expect(401);
    await api()
      .get(`/stripe/connect?storeId=${a}`)
      .set('Authorization', token(actor, { secret: 'other-fixture-secret' }))
      .expect(401);
    noRemote();
  });
});
