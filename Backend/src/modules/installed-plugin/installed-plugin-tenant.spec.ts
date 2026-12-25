import {
  INestApplication,
  Injectable,
  ValidationPipe,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule, PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request = require('supertest');
import { InstalledPluginController } from './installed-plugin.controller';
import { InstalledPluginService } from './installed-plugin.service';
import { InstalledPlugin } from './entities/installed-plugin.entity';
import { StoreService } from '../store/store.service';
import { StoreAccessService } from '../store-team/store-access.service';
import { NotificationService } from '../notification/notification.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { StorePermissionGuard } from '../auth/guards/store-permission.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';

const secret = 'isolated-installed-plugin-test-secret-not-production';
@Injectable()
class InstallationTestJwt extends PassportStrategy(Strategy, 'jwt') {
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
const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ia = '11111111-1111-4111-8111-111111111111';
const ib = '22222222-2222-4222-8222-222222222222';
const p = '33333333-3333-4333-8333-333333333333';
const freshPlugin = '44444444-4444-4444-8444-444444444444';
const newId = '55555555-5555-4555-8555-555555555555';
const inactiveId = '66666666-6666-4666-8666-666666666666';
const archivedId = '77777777-7777-4777-8777-777777777777';
const absent = '88888888-8888-4888-8888-888888888888';
const owner = { userId: 'owner-a', role: 'store_owner' };
const other = { userId: 'owner-b', role: 'store_owner' };
const admin = { userId: 'admin', role: 'ADMIN' };
const member = { userId: 'member-a', role: 'user' };
const limited = { userId: 'limited-a', role: 'user' };
const buyer = { userId: 'buyer', role: 'user' };
const dto = (storeId = a) => ({
  store_id: storeId,
  plugin_id: freshPlugin,
  enabled: true,
  config: { mode: 'test' },
});
const store = (id: string, userId: string) => ({
  id,
  name: `Store ${userId}`,
  slug: userId,
  stripe_account_id: 'acct_test_only',
  owner: {
    id: userId,
    username: userId,
    email: 'owner@example.invalid',
    password: 'synthetic-hash',
    phone: '123',
    preferences: { private: true },
  },
});
const plugin = (patch: any = {}) => ({
  id: p,
  name: 'Test plugin',
  identifier: 'test-plugin',
  category: 'other',
  version: '1.0',
  sdk_version: '1.0',
  is_active: true,
  is_archived: false,
  ...patch,
});
const actions = [
  'create',
  'global',
  'list',
  'detail',
  'update',
  'remove',
] as const;
const itemActions = ['detail', 'update', 'remove'] as const;

describe('Installed plugin management tenant isolation (real JWT/controller/service/team; mock persistence)', () => {
  let app: INestApplication,
    jwt: JwtService,
    service: InstalledPluginService,
    team: StoreAccessService;
  let rows: any[], stores: any[];
  const repo: any = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };
  const storesRepo: any = { findOne: jest.fn() };
  const membersRepo: any = { findOne: jest.fn() };
  const storeService: any = { findOne: jest.fn() };
  const notify: any = { sendToStores: jest.fn() };
  const audit: any = { record: jest.fn() };
  const api = () => request(app.getHttpServer());
  const sign = (actor: any, opts: any = {}) =>
    jwt.sign({ sub: actor.userId, role: actor.role }, opts);
  const auth = (req: any, actor: any = owner) =>
    req.set('Authorization', `Bearer ${sign(actor)}`);
  const itemReq = (
    op: (typeof itemActions)[number],
    id = ia,
    hint?: string,
  ) => {
    const url = `/installed-plugins/${id}${hint === undefined ? '' : `?storeId=${hint}`}`;
    return op === 'detail'
      ? api().get(url)
      : op === 'update'
        ? api().patch(url).send({ enabled: false })
        : api().delete(url);
  };
  const http = (op: (typeof actions)[number]) =>
    op === 'create'
      ? api().post('/installed-plugins').send(dto())
      : op === 'global'
        ? api().get('/installed-plugins')
        : op === 'list'
          ? api().get(`/installed-plugins/store/${a}`)
          : itemReq(op, ia, a);
  // The baseline had only a raw store listing. Compare that old management entry
  // point to the new dedicated actor-aware entry point, while preserving runtime callers.
  const listForActor = (storeId: any, actor: any) => {
    const s = service as any;
    return typeof s.findAllByStoreForActor === 'function'
      ? s.findAllByStoreForActor(storeId, actor)
      : s.findAllByStore(storeId, actor);
  };
  const globalList = (actor: any) => (service.findAll as any)(actor);
  const direct = (op: (typeof actions)[number], actor: any) => {
    switch (op) {
      case 'create':
        return service.create(dto(), actor);
      case 'global':
        return globalList(actor);
      case 'list':
        return listForActor(a, actor);
      case 'detail':
        return service.findOne(ia, actor);
      case 'update':
        return service.update(ia, { enabled: false }, actor);
      case 'remove':
        return service.remove(ia, actor);
    }
  };
  const noWrites = () => {
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
    expect(notify.sendToStores).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  };
  const noReads = () => {
    expect(repo.find).not.toHaveBeenCalled();
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(storeService.findOne).not.toHaveBeenCalled();
  };
  const matches = (r: any, w: any = {}) =>
    Object.entries(w).every(([k, v]) => r[k] === v);
  const clone = (r: any) => JSON.parse(JSON.stringify(r));
  beforeAll(async () => {
    team = new StoreAccessService(storesRepo, membersRepo);
    const mod = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret, signOptions: { expiresIn: '1h' } }),
      ],
      controllers: [InstalledPluginController],
      providers: [
        InstallationTestJwt,
        JwtAuthGuard,
        RolesGuard,
        StorePermissionGuard,
        InstalledPluginService,
        { provide: getRepositoryToken(InstalledPlugin), useValue: repo },
        { provide: StoreService, useValue: storeService },
        { provide: StoreAccessService, useValue: team },
        { provide: NotificationService, useValue: notify },
        { provide: AuditLogService, useValue: audit },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = mod.get(JwtService);
    service = mod.get(InstalledPluginService);
  });
  afterAll(async () => {
    if (app) await app.close();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    stores = [store(a, owner.userId), store(b, other.userId)];
    const row = (
      id: string,
      storeId: string,
      plug: any = plugin(),
      enabled = true,
    ) => ({
      id,
      store_id: storeId,
      plugin_id: plug.id,
      enabled,
      config: { mode: 'test', tenant: storeId },
      store: stores.find((s) => s.id === storeId),
      plugin: plug,
      created_at: '2026-01-01T00:00:00.000Z',
    });
    rows = [
      row(ia, a),
      row(ib, b),
      row(inactiveId, a, plugin({ is_active: false })),
      row(archivedId, a, plugin({ is_archived: true })),
    ];
    storesRepo.findOne.mockImplementation(
      async ({ where }: any) => stores.find((s) => s.id === where.id) ?? null,
    );
    storeService.findOne.mockImplementation(
      async (id: string) => stores.find((s) => s.id === id) ?? null,
    );
    membersRepo.findOne.mockImplementation(async ({ where }: any) =>
      where.store.id === a &&
      [member.userId, limited.userId].includes(where.user.id)
        ? { role: { canManagePlugins: where.user.id === member.userId } }
        : null,
    );
    repo.find.mockImplementation(async (opts: any) =>
      rows
        .filter((r) => matches(r, opts?.where))
        .map((r) => {
          const c = clone(r);
          if (!opts?.relations?.includes('store')) delete c.store;
          return c;
        }),
    );
    repo.findOne.mockImplementation(async (opts: any) => {
      const r = rows.find((r) => matches(r, opts.where));
      if (!r) return null;
      const c = clone(r);
      if (!opts?.relations?.includes('store')) delete c.store;
      if (!opts?.relations?.includes('plugin')) delete c.plugin;
      return c;
    });
    repo.create.mockImplementation((r: any) => ({ enabled: true, ...r }));
    repo.save.mockImplementation(async (r: any) => {
      const saved = { id: newId, ...r };
      const i = rows.findIndex((x) => x.id === saved.id);
      if (i < 0) rows.push(saved);
      else rows[i] = saved;
      return saved;
    });
    repo.remove.mockImplementation(async (r: any) => {
      rows = rows.filter((x) => x.id !== r.id);
      return r;
    });
    repo.manager = {
      query: jest.fn(),
      transaction: async (fn: any) => fn(repo.manager),
      findOne: async (entity: any, { where }: any) =>
        entity.name === 'Store'
          ? storesRepo.findOne({ where })
          : where.id === freshPlugin
            ? plugin({ id: freshPlugin })
            : (rows.find((r) => r.plugin_id === where.id)?.plugin ?? null),
      getRepository: (entity: any) =>
        entity.name === 'Store'
          ? storesRepo
          : entity.name === 'StoreMember'
            ? membersRepo
            : repo,
    };
    notify.sendToStores.mockResolvedValue(undefined);
    audit.record.mockResolvedValue(undefined);
  });
  // HTTP tests with real guards and DTOs.
  it.each(actions)('IP-01 unauthenticated %s rejected', async (op) => {
    await http(op).expect(401);
    noReads();
    noWrites();
  });
  it.each([owner, member, admin])(
    'IP-02 frontend snake_case install without query works for %p',
    async (actor) => {
      const r = await auth(
        api().post('/installed-plugins').send(dto()),
        actor,
      ).expect(201);
      expect(r.body).toMatchObject({
        id: newId,
        store_id: a,
        plugin_id: freshPlugin,
        enabled: true,
      });
      expect(audit.record).toHaveBeenCalledTimes(1);
    },
  );
  it.each([owner, member])(
    'IP-03 authorized install ignores unrelated store hint for %p',
    async (actor) => {
      await auth(
        api().post(`/installed-plugins?storeId=${b}`).send(dto()),
        actor,
      ).expect(201);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ store_id: a, plugin_id: freshPlugin }),
      );
    },
  );
  it('IP-04 own query hint cannot install into foreign store', async () => {
    await auth(
      api().post(`/installed-plugins?storeId=${a}`).send(dto(b)),
    ).expect(403);
    noWrites();
  });
  it.each([buyer, limited, other])(
    'IP-05 no plugin permission cannot install or list %p',
    async (actor) => {
      await auth(
        api().post(`/installed-plugins?storeId=${a}`).send(dto()),
        actor,
      ).expect(403);
      await auth(api().get(`/installed-plugins/store/${a}`), actor).expect(403);
      noWrites();
    },
  );
  it.each(itemActions)(
    'IP-06 actual tenant permits %s without query hint',
    async (op) => {
      await auth(itemReq(op)).expect(200);
    },
  );
  it.each(itemActions)(
    'IP-07 misleading foreign hint cannot deny legitimate %s',
    async (op) => {
      await auth(itemReq(op, ia, b), member).expect(200);
    },
  );
  it.each(itemActions)(
    'IP-08 own hint cannot authorize foreign %s',
    async (op) => {
      await auth(itemReq(op, ib, a)).expect(403);
      noWrites();
    },
  );
  it.each(itemActions)(
    'IP-09 member without plugin permission cannot %s',
    async (op) => {
      await auth(itemReq(op, ia, a), limited).expect(403);
      noWrites();
    },
  );
  it('IP-10 owner and delegate list only own active-catalog installations', async () => {
    for (const actor of [owner, member]) {
      const r = await auth(
        api().get(`/installed-plugins/store/${a}`),
        actor,
      ).expect(200);
      expect(r.body.map((x: any) => x.id)).toEqual([ia]);
    }
    expect(repo.find).toHaveBeenCalledWith({
      where: { store_id: a },
      relations: ['plugin'],
    });
  });
  it('IP-11 local disabled installation remains visible for management', async () => {
    rows[0].enabled = false;
    const r = await auth(api().get(`/installed-plugins/store/${a}`)).expect(
      200,
    );
    expect(r.body[0]).toMatchObject({ id: ia, enabled: false });
  });
  it('IP-12 admin global listing includes all installations and denies nonadmins', async () => {
    for (const actor of [owner, member, buyer])
      await auth(api().get('/installed-plugins'), actor).expect(403);
    const r = await auth(api().get('/installed-plugins'), admin).expect(200);
    expect(r.body.map((x: any) => x.id)).toEqual([
      ia,
      ib,
      inactiveId,
      archivedId,
    ]);
  });
  it('IP-13 signed role array cannot access global list', async () => {
    await auth(api().get('/installed-plugins'), {
      ...admin,
      role: ['admin'],
    }).expect(403);
    noReads();
  });
  it('IP-14 missing subject cannot access global or store list', async () => {
    for (const url of ['/installed-plugins', `/installed-plugins/store/${a}`])
      await auth(api().get(url), { role: 'admin' }).expect(403);
    noReads();
  });
  it('IP-15 expired and forged token rejected', async () => {
    await api()
      .get('/installed-plugins')
      .set('Authorization', `Bearer ${sign(admin, { expiresIn: -60 })}`)
      .expect(401);
    await api()
      .get(`/installed-plugins/store/${a}`)
      .set(
        'Authorization',
        `Bearer ${sign(owner, { secret: 'another-test-secret' })}`,
      )
      .expect(401);
    noReads();
  });
  it('IP-16 detail and global views never expose owner password or private profile', async () => {
    const detail = await auth(itemReq('detail', ia, a)).expect(200);
    const global = await auth(api().get('/installed-plugins'), admin).expect(
      200,
    );
    for (const row of [detail.body, ...global.body]) {
      expect(row.store.owner.id).toBeTruthy();
      expect(row.store.owner).not.toHaveProperty('password');
      expect(row.store.owner).not.toHaveProperty('preferences');
      expect(row.store).not.toHaveProperty('stripe_account_id');
    }
  });
  it('IP-17 patch response also sanitizes nested owner', async () => {
    const r = await auth(itemReq('update', ia, a)).expect(200);
    expect(r.body.enabled).toBe(false);
    expect(r.body.store.owner).not.toHaveProperty('password');
  });
  it('IP-18 authenticated management reads and writes are no-store', async () => {
    for (const makeReq of [
      () => api().get('/installed-plugins'),
      () => api().get(`/installed-plugins/store/${a}`),
      () => itemReq('detail', ia, a),
      () => itemReq('update', ia, a),
      () => api().post('/installed-plugins').send(dto()),
      () => itemReq('remove', ia, a),
    ]) {
      const r = await auth(makeReq(), admin);
      expect([200, 201]).toContain(r.status);
      expect(r.headers['cache-control']).toContain('no-store');
    }
  });
  it('IP-19 malformed IDs and missing installations return 400/404', async () => {
    await auth(api().get('/installed-plugins/not-a-uuid'), admin).expect(400);
    await auth(api().get('/installed-plugins/store/not-a-uuid'), admin).expect(
      400,
    );
    await auth(api().get(`/installed-plugins/${absent}`), admin).expect(404);
  });
  // Service tests: same spec compiles against both versions.
  it.each(actions)(
    'IP-20 missing actor rejected before lookup for %s',
    async (op) => {
      await expect(direct(op, undefined)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      noReads();
      noWrites();
    },
  );
  it.each(actions)(
    'IP-21 malformed role array rejected before lookup for %s',
    async (op) => {
      await expect(
        direct(op, { ...owner, role: ['admin'] }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      noReads();
      noWrites();
    },
  );
  it.each([owner, member, buyer])(
    'IP-22 direct global read rejects %p',
    async (actor) => {
      await expect(globalList(actor)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      noReads();
    },
  );
  it.each([other, limited, buyer])(
    'IP-23 direct management list rejects %p',
    async (actor) => {
      await expect(listForActor(a, actor)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      noReads();
    },
  );
  it.each([owner, member, admin])(
    'IP-24 direct management list scopes authorized actor %p',
    async (actor) => {
      const r = await listForActor(a, actor);
      expect(r.map((x: any) => x.id)).toEqual([ia]);
      expect(repo.find).toHaveBeenCalledWith({
        where: { store_id: a },
        relations: ['plugin'],
      });
    },
  );
  it.each([undefined, null, 'bad'])(
    'IP-25 invalid store id %p cannot reach persistence',
    async (storeId) => {
      await expect(listForActor(storeId, admin)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noReads();
    },
  );
  it.each([undefined, null, 'bad'])(
    'IP-26 invalid installation id %p cannot reach persistence',
    async (id) => {
      await expect(service.findOne(id as any, admin)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noReads();
    },
  );
  it('IP-27 invalid direct create plugin id rejected before lookup', async () => {
    await expect(
      service.create({ ...dto(), plugin_id: 'bad' }, owner),
    ).rejects.toBeInstanceOf(BadRequestException);
    noReads();
    noWrites();
  });
  it('IP-28 invalid direct create store id rejected before lookup', async () => {
    await expect(
      service.create({ ...dto(), store_id: undefined } as any, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
    noReads();
    noWrites();
  });
  it.each(['create', 'list', 'detail', 'update', 'remove'] as const)(
    'IP-29 explicit false permission fails closed for %s',
    async (op) => {
      const original = team.validateStoreAccess;
      team.validateStoreAccess = jest.fn().mockResolvedValue(false);
      try {
        await expect(direct(op, owner)).rejects.toBeInstanceOf(
          ForbiddenException,
        );
        noWrites();
      } finally {
        team.validateStoreAccess = original;
      }
    },
  );
  it('IP-30 direct install ignores forged entity id and relations', async () => {
    const r = await service.create(
      {
        ...dto(),
        id: ib,
        created_at: 'forged',
        store: stores[1],
        plugin: plugin(),
        webhookEvents: [{}],
      } as any,
      owner,
    );
    expect(r.id).toBe(newId);
    const input = repo.create.mock.calls[0][0];
    expect(input).toEqual(dto());
  });
  it('IP-31 existing update still ignores forged id and relations', async () => {
    const r = await service.update(
      ia,
      {
        id: ib,
        store: stores[1],
        plugin: plugin({ id: freshPlugin }),
        enabled: false,
      } as any,
      owner,
    );
    expect(r).toMatchObject({
      id: ia,
      store_id: a,
      plugin_id: p,
      enabled: false,
    });
  });
  it.each([{ store_id: b }, { plugin_id: freshPlugin }])(
    'IP-32 existing binding cannot be changed %p',
    async (patch) => {
      await expect(service.update(ia, patch, owner)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noWrites();
    },
  );
  it.each(itemActions)(
    'IP-33 prior direct foreign %s remains denied',
    async (op) => {
      const result =
        op === 'detail'
          ? service.findOne(ib, owner)
          : op === 'update'
            ? service.update(ib, { enabled: false }, owner)
            : service.remove(ib, owner);
      await expect(result).rejects.toBeInstanceOf(ForbiddenException);
      noWrites();
    },
  );
  it('IP-34 runtime listing stays compatible and separate from HTTP actor checks', async () => {
    const r = await service.findAllByStore(a);
    expect(r.map((x) => x.id)).toEqual([ia]);
    expect(r[0].config).toEqual({ mode: 'test', tenant: a });
  });
  it('IP-35 runtime rejects invalid store id rather than issuing unscoped query', async () => {
    await expect(
      service.findAllByStore(undefined as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    noReads();
  });
  it('IP-36 missing store on authorized install fails without writing', async () => {
    await expect(service.create(dto(absent), admin)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    noWrites();
  });
  it('IP-37 direct global and detail responses do not mutate stored owner', async () => {
    const r = await globalList(admin);
    const d = await service.findOne(ia, owner);
    expect(r[0].store.owner).not.toHaveProperty('password');
    expect(d.store?.owner).not.toHaveProperty('password');
    expect(stores[0].owner.password).toBe('synthetic-hash');
  });
});
