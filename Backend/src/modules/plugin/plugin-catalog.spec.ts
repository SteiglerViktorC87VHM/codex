import {
  INestApplication,
  Injectable,
  ValidationPipe,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule, PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request = require('supertest');
import { PluginController } from './plugin.controller';
import { PluginService } from './plugin.service';
import { Plugin } from './entities/plugin.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { NotificationService } from '../notification/notification.service';

const secret = 'isolated-catalog-test-secret-never-production';
@Injectable()
class CatalogTestJwt extends PassportStrategy(Strategy, 'jwt') {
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
const c = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const missing = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const admin = { userId: 'admin-1', role: 'admin' };
const owner = { userId: 'owner-1', role: 'store_owner' };
const buyer = { userId: 'buyer-1', role: 'user' };
const dto = () => ({
  name: 'Test integration',
  identifier: 'test_integration',
  version: '1.0.0',
  sdk_version: '1.0.0',
  category: 'other',
  description: 'Description',
  ui_manifest: { authType: 'API_KEY', fields: [] },
});
const row = (id = a, patch: any = {}) => ({
  ...dto(),
  id,
  is_active: true,
  is_archived: false,
  ...patch,
});
const writes = ['create', 'update', 'remove', 'active', 'archive'] as const;

describe('Global plugin catalog (real JWT/controller/service; mock persistence)', () => {
  let app: INestApplication, jwt: JwtService, service: PluginService;
  let rows: any[];
  const qb: any = {
    select: jest.fn(),
    from: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    update: jest.fn(),
    set: jest.fn(),
    getRawMany: jest.fn(),
    execute: jest.fn(),
  };
  const repo: any = {
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    manager: { createQueryBuilder: jest.fn() },
  };
  const notify = { sendToStores: jest.fn() };
  const api = () => request(app.getHttpServer());
  const signed = (actor: any, options: any = {}) =>
    jwt.sign({ sub: actor.userId, role: actor.role }, options);
  const auth = (req: any, actor = admin) =>
    req.set('Authorization', `Bearer ${signed(actor)}`);
  const httpWrite = (op: (typeof writes)[number]) => {
    switch (op) {
      case 'create':
        return api().post('/plugins').send(dto());
      case 'update':
        return api().patch(`/plugins/${a}`).send({ name: 'Changed' });
      case 'remove':
        return api().delete(`/plugins/${a}`);
      case 'active':
        return api()
          .patch(`/plugins/${a}/toggle-active`)
          .send({ is_active: false });
      case 'archive':
        return api()
          .patch(`/plugins/${a}/toggle-archive`)
          .send({ is_archived: true });
    }
  };
  // Casts keep this exact spec compilable against both the original and fixed signatures.
  const directWrite = (op: (typeof writes)[number], actor: any) => {
    const s = service as any;
    switch (op) {
      case 'create':
        return s.create(dto(), actor);
      case 'update':
        return s.update(a, { name: 'Changed' }, actor);
      case 'remove':
        return s.remove(a, actor);
      case 'active':
        return s.toggleActive(a, false, actor);
      case 'archive':
        return s.toggleArchive(a, true, actor);
    }
  };
  const adminList = (search: any, archived: any, actor: any = admin) =>
    (service.findAllForAdmin as any)(search, archived, actor);
  const detail = (id: any, actor: any) => (service.findOne as any)(id, actor);
  const activeList = (actor: any) => (service.findAllActive as any)(actor);
  const noWrites = () => {
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
    expect(qb.execute).not.toHaveBeenCalled();
    expect(notify.sendToStores).not.toHaveBeenCalled();
  };
  const noRead = () => {
    expect(repo.find).not.toHaveBeenCalled();
    expect(repo.findOne).not.toHaveBeenCalled();
  };
  const matches = (r: any, where: any): boolean =>
    Array.isArray(where)
      ? where.some((w) => matches(r, w))
      : Object.entries(where ?? {}).every(([k, v]: any) => {
          // Search contract is tested by inspecting the actual TypeORM FindOperator separately.
          if (v && typeof v === 'object' && v.type === 'ilike')
            return String(r[k] ?? '')
              .toLowerCase()
              .includes(String(v.value).slice(1, -1).toLowerCase());
          return r[k] === v;
        });
  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret, signOptions: { expiresIn: '1h' } }),
      ],
      controllers: [PluginController],
      providers: [
        CatalogTestJwt,
        JwtAuthGuard,
        RolesGuard,
        PluginService,
        { provide: getRepositoryToken(Plugin), useValue: repo },
        { provide: NotificationService, useValue: notify },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwt = mod.get(JwtService);
    service = mod.get(PluginService);
  });
  afterAll(async () => {
    if (app) await app.close();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    rows = [
      row(a),
      row(b, { name: 'Inactive', identifier: 'inactive', is_active: false }),
      row(c, { name: 'Archived', identifier: 'archived', is_archived: true }),
    ];
    repo.find.mockImplementation(async ({ where }: any) =>
      rows.filter((r) => matches(r, where)).map((r) => ({ ...r })),
    );
    repo.findOne.mockImplementation(async ({ where }: any) => {
      const r = rows.find((r) => matches(r, where));
      return r ? { ...r } : null;
    });
    repo.create.mockImplementation((r: any) => ({
      is_active: true,
      is_archived: false,
      ...r,
    }));
    repo.save.mockImplementation(async (r: any) => ({ id: missing, ...r }));
    repo.remove.mockImplementation(async (r: any) => r);
    for (const k of ['select', 'from', 'where', 'andWhere', 'update', 'set'])
      qb[k].mockReturnValue(qb);
    qb.getRawMany.mockResolvedValue([{ storeId: 'store-a' }]);
    qb.execute.mockResolvedValue({ affected: 1 });
    repo.manager.createQueryBuilder.mockReturnValue(qb);
    Object.assign(repo.manager, {
      transaction: async (fn: any) => fn(repo.manager),
      getRepository: () => repo,
      findOne: (_entity: any, opts: any) => repo.findOne(opts),
      count: async () => 0,
    });
    notify.sendToStores.mockResolvedValue(undefined);
  });
  it.each(writes)(
    'PC-01 unauthenticated %s returns 401 without writes',
    async (op) => {
      await httpWrite(op).expect(401);
      noWrites();
      noRead();
    },
  );
  it.each(writes)('PC-02 buyer %s returns 403 without writes', async (op) => {
    await auth(httpWrite(op), buyer).expect(403);
    noWrites();
    noRead();
  });
  it.each(writes)(
    'PC-03 store owner %s returns 403 without writes',
    async (op) => {
      await auth(httpWrite(op), owner).expect(403);
      noWrites();
      noRead();
    },
  );
  it.each(writes)('PC-04 admin %s preserves existing API', async (op) => {
    await auth(httpWrite(op), { ...admin, role: 'ADMIN' }).expect(
      op === 'create' ? 201 : 200,
    );
    if (op === 'remove') expect(repo.remove).toHaveBeenCalledTimes(1);
    else expect(repo.save).toHaveBeenCalledTimes(1);
  });
  it('PC-05 invalid and forged signatures cannot create', async () => {
    await api()
      .post('/plugins')
      .set('Authorization', 'Bearer invalid')
      .send(dto())
      .expect(401);
    await api()
      .post('/plugins')
      .set(
        'Authorization',
        `Bearer ${signed(admin, { secret: 'another-isolated-secret' })}`,
      )
      .send(dto())
      .expect(401);
    noWrites();
  });
  it('PC-06 expired admin JWT cannot update', async () => {
    await api()
      .patch(`/plugins/${a}`)
      .set('Authorization', `Bearer ${signed(admin, { expiresIn: -60 })}`)
      .send({ name: 'Changed' })
      .expect(401);
    noWrites();
  });
  it('PC-07 role array in signed JWT cannot update', async () => {
    await auth(httpWrite('update'), {
      ...admin,
      role: ['admin'],
    } as any).expect(403);
    noWrites();
  });
  it('PC-08 missing JWT subject cannot create', async () => {
    await auth(httpWrite('create'), { role: 'admin' } as any).expect(403);
    noWrites();
  });
  it('PC-09 marketplace and admin lists still require authentication', async () => {
    await api().get('/plugins').expect(401);
    await api().get('/plugins/all').expect(401);
    noRead();
  });
  it('PC-10 buyer and owner marketplace only includes active unarchived plugins', async () => {
    for (const actor of [buyer, owner]) {
      const r = await auth(api().get('/plugins'), actor).expect(200);
      expect(r.body.map((p: any) => p.id)).toEqual([a]);
    }
  });
  it('PC-11 admin marketplace also filters inactive and archived', async () => {
    const r = await auth(api().get('/plugins')).expect(200);
    expect(r.body.map((p: any) => p.id)).toEqual([a]);
  });
  it('PC-12 buyer and owner cannot list admin catalog', async () => {
    for (const actor of [buyer, owner])
      await auth(api().get('/plugins/all'), actor).expect(403);
    noRead();
  });
  it('PC-13 admin main and archive tabs preserve scope', async () => {
    expect(
      (
        await auth(api().get('/plugins/all?isArchived=false')).expect(200)
      ).body.map((p: any) => p.id),
    ).toEqual([a, b]);
    expect(
      (
        await auth(api().get('/plugins/all?isArchived=true')).expect(200)
      ).body.map((p: any) => p.id),
    ).toEqual([c]);
  });
  it('PC-14 unauthenticated detail is rejected', async () => {
    await api().get(`/plugins/${a}`).expect(401);
    noRead();
  });
  it('PC-15 owner can read active detail', async () => {
    const r = await auth(api().get(`/plugins/${a}`), owner).expect(200);
    expect(r.body.id).toBe(a);
  });
  it.each([b, c])('PC-16 nonadmin cannot read hidden plugin %s', async (id) => {
    await auth(api().get(`/plugins/${id}`), owner).expect(404);
    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id, is_active: true, is_archived: false },
    });
  });
  it('PC-17 admin can read hidden plugin details', async () => {
    for (const id of [b, c])
      await auth(api().get(`/plugins/${id}`)).expect(200);
  });
  it('PC-18 missing plugin and malformed route id remain 404/400', async () => {
    await auth(api().get(`/plugins/${missing}`)).expect(404);
    await auth(api().get('/plugins/not-a-uuid')).expect(400);
  });
  it('PC-19 authenticated catalog reads are no-store', async () => {
    for (const path of ['/plugins', '/plugins/all', `/plugins/${a}`])
      await auth(api().get(path))
        .expect('Cache-Control', 'no-store')
        .expect(200);
  });
  it.each(writes)(
    'PC-20 direct %s requires actor before any lookup',
    async (op) => {
      await expect(directWrite(op, undefined)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      noRead();
      noWrites();
    },
  );
  it.each(writes)('PC-21 direct %s rejects store owner', async (op) => {
    await expect(directWrite(op, owner)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noRead();
    noWrites();
  });
  it.each([
    undefined,
    buyer,
    owner,
    { ...admin, role: ['admin'] },
    { role: 'admin' },
  ])(
    'PC-22 global service rejects invalid/nonadmin actor %p',
    async (actor) => {
      await expect(
        (service.findAllForAdmin as any)(undefined, false, actor),
      ).rejects.toBeInstanceOf(ForbiddenException);
      noRead();
    },
  );
  it('PC-23 direct marketplace/detail require actor', async () => {
    await expect(activeList(undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(detail(a, undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    noRead();
  });
  it('PC-24 direct detail rejects invalid ID before lookup', async () => {
    await expect(detail(undefined, admin)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    noRead();
  });
  it('PC-25 direct create ignores forged identity/state/relations', async () => {
    await (service.create as any)(
      {
        ...dto(),
        id: b,
        is_active: false,
        is_archived: true,
        installedPlugins: [{ id: b }],
        created_at: 'forged',
      },
      admin,
    );
    expect(repo.create).toHaveBeenCalledWith({
      ...dto(),
      is_active: true,
      is_archived: false,
    });
  });
  it('PC-26 direct update ignores forged identity/state/relations', async () => {
    await (service.update as any)(
      a,
      {
        name: 'Changed',
        id: b,
        is_active: false,
        is_archived: true,
        installedPlugins: [{ id: b }],
        created_at: 'forged',
      },
      admin,
    );
    expect(repo.save).toHaveBeenCalledWith({ ...row(a), name: 'Changed' });
  });
  it('PC-27 normal HTTP update ignores legacy frontend lifecycle flags', async () => {
    await auth(
      api()
        .patch(`/plugins/${b}`)
        .send({ name: 'Changed', is_active: true, is_archived: false }),
    ).expect(200);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: b,
        is_active: false,
        is_archived: false,
        name: 'Changed',
      }),
    );
  });
  it.each([
    { name: '  ' },
    { identifier: null },
    { version: 42 },
    { sdk_version: '' },
    { category: 'unsupported' },
    { description: 42 },
    { ui_manifest: [] },
    { name: 'x'.repeat(256) },
  ])('PC-28 invalid direct create %p rejects', async (patch) => {
    await expect(
      (service.create as any)({ ...dto(), ...patch }, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
    noWrites();
  });
  it.each([{ name: null }, { category: '' }, { sdk_version: 42 }])(
    'PC-29 invalid direct patch %p rejects',
    async (patch) => {
      await expect(
        (service.update as any)(a, patch, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      noWrites();
    },
  );
  it('PC-30 optional description and manifest may be cleared', async () => {
    await (service.update as any)(
      a,
      { description: null, ui_manifest: null },
      admin,
    );
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ description: null, ui_manifest: null }),
    );
  });
  it.each(['active', 'archive'])(
    'PC-31 invalid %s flags reject at HTTP boundary',
    async (kind) => {
      const key = kind === 'active' ? 'is_active' : 'is_archived';
      for (const body of [
        {},
        { [key]: null },
        { [key]: 'false' },
        { [key]: 0 },
      ])
        await auth(
          api().patch(`/plugins/${a}/toggle-${kind}`).send(body),
        ).expect(400);
      noWrites();
    },
  );
  it.each(['active', 'archive'])(
    'PC-32 invalid direct %s flag rejects before lookup',
    async (kind) => {
      const method = kind === 'active' ? 'toggleActive' : 'toggleArchive';
      await expect(
        (service as any)[method](a, 'false', admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      noRead();
      noWrites();
    },
  );
  it.each(['yes', '', 'TRUE'])(
    'PC-33 invalid archive query %p rejects',
    async (value) => {
      await auth(api().get(`/plugins/all?isArchived=${value}`)).expect(400);
      noRead();
    },
  );
  it.each([
    { search: ['x'], archived: false },
    { search: 'x'.repeat(201), archived: false },
    { search: null, archived: false },
    { search: undefined, archived: 'false' },
  ])(
    'PC-34 invalid direct catalog filter %p rejects',
    async ({ search, archived }) => {
      await expect(adminList(search, archived)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      noRead();
    },
  );
  it('PC-35 version search v1.0 preserves archive scope', async () => {
    await adminList('v1.0', true);
    const where = repo.find.mock.calls[0][0].where;
    expect(where.every((w: any) => w.is_archived === true)).toBe(true);
    expect(where[3].version.value).toBe('%1.0%');
  });
  it('PC-36 Hungarian category search preserves scope', async () => {
    await adminList('fizetés', false);
    expect(repo.find.mock.calls[0][0].where).toContainEqual({
      is_archived: false,
      category: 'payment',
    });
  });
  it('PC-37 LIKE metacharacters are treated literally', async () => {
    await adminList('a%b_c\\', false);
    expect(repo.find.mock.calls[0][0].where[0].name.value).toBe(
      '%a\\%b\\_c\\\\%',
    );
  });
  it('PC-38 single v version search does not broaden to all versions', async () => {
    await adminList('v', false);
    expect(repo.find.mock.calls[0][0].where[3].version.value).toBe('%v%');
  });
  it.each(['create', 'update'])(
    'PC-39 unique conflict on %s becomes 409',
    async (op) => {
      repo.save.mockRejectedValueOnce({ code: '23505' });
      await expect(directWrite(op as any, admin)).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );
  it('PC-40 unrelated persistence error is preserved', async () => {
    const error = new Error('database unavailable');
    repo.save.mockRejectedValueOnce(error);
    await expect(directWrite('create', admin)).rejects.toBe(error);
  });
});
