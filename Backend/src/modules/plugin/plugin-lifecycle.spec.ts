import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PluginService } from './plugin.service';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';
import { Plugin } from './entities/plugin.entity';
import { InstalledPlugin } from '../installed-plugin/entities/installed-plugin.entity';
import { Store } from '../store/entities/store.entity';

// Mock persistence: transactions are serialized and rolled back in memory. This
// proves service behavior and requested lock order, not PostgreSQL lock behavior.
const p = '11111111-1111-4111-8111-111111111111',
  q = '22222222-2222-4222-8222-222222222222';
const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const i = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  j = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const admin = { userId: 'admin', role: 'admin' },
  owner = { userId: 'owner', role: 'store_owner' };
const copy = (x: any) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const matches = (x: any, w: any) =>
  x && Object.entries(w ?? {}).every(([k, v]) => x[k] === v);
const dto = (store = a, plugin = p) => ({
  store_id: store,
  plugin_id: plugin,
  enabled: true,
  config: { mode: 'new' },
});
const tick = () => new Promise<void>((r) => setImmediate(r));
function gate() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>((r) => (enter = r)),
    open = new Promise<void>((r) => (release = r));
  return {
    entered,
    release,
    wait: async () => {
      enter();
      await open;
    },
  };
}

describe('Plugin lifecycle (real services; simulated transactions and rollback)', () => {
  let catalog: PluginService,
    installed: InstalledPluginService,
    plugins: any[],
    rows: any[],
    stores: any[],
    events: any[];
  let queue: Promise<any>,
    inTx: boolean,
    failCommit: boolean,
    failDisable: boolean,
    failCatalog: boolean,
    failInsert: any,
    seq: number,
    permission: boolean;
  let beforeInstallSave: (() => Promise<void>) | undefined,
    beforeCatalogSave: (() => Promise<void>) | undefined;
  const notify = { sendToStores: jest.fn() },
    audit = { record: jest.fn() },
    team = { validateStoreAccess: jest.fn() },
    store = { findOne: jest.fn() };
  const cat: any = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };
  const repo: any = {
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const manager: any = {
    query: jest.fn(),
    findOne: jest.fn(),
    count: jest.fn(),
    getRepository: jest.fn(),
    transaction: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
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
  const P = () => plugins.find((x) => x.id === p),
    I = () => rows.find((x) => x.id === i),
    J = () => rows.find((x) => x.id === j);
  const activate = (v: boolean) => catalog.toggleActive(p, v, admin),
    archive = (v: boolean) => catalog.toggleArchive(p, v, admin),
    patch = (v: any) => installed.update(i, v, owner);
  const add = (s = a, k = p) => installed.create(dto(s, k), owner);
  const upsert = () =>
    installed.upsertSystemPlugin(a, 'test-plugin', { mode: 'system' });
  const put = (
    s = a,
    k = p,
    id = i,
    enabled = true,
    config: any = { mode: 'old' },
  ) => rows.push({ id, store_id: s, plugin_id: k, enabled, config });
  const noSide = () => {
    expect(notify.sendToStores).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  };
  const noInsert = () => {
    expect(repo.save).not.toHaveBeenCalled();
    noSide();
  };
  beforeEach(() => {
    jest.resetAllMocks();
    queue = Promise.resolve();
    inTx = false;
    failCommit = failDisable = failCatalog = false;
    failInsert = undefined;
    seq = 0;
    permission = true;
    beforeInstallSave = beforeCatalogSave = undefined;
    plugins = [
      {
        id: p,
        name: 'Test',
        identifier: 'test-plugin',
        category: 'other',
        is_active: true,
        is_archived: false,
      },
      {
        id: q,
        name: 'Other',
        identifier: 'other',
        category: 'other',
        is_active: true,
        is_archived: false,
      },
    ];
    rows = [];
    stores = [{ id: a }, { id: b }];
    events = [];
    cat.manager = repo.manager = manager;
    const hydrate = (row: any, options: any) => {
      const r = copy(row);
      if (!r) return r;
      if (options.relations?.includes('plugin'))
        r.plugin = copy(plugins.find((x) => x.id === r.plugin_id));
      if (options.relations?.includes('store'))
        r.store = copy(stores.find((x) => x.id === r.store_id));
      return r;
    };
    cat.findOne.mockImplementation(async (o: any) =>
      copy(plugins.find((x) => matches(x, o.where)) ?? null),
    );
    cat.create.mockImplementation((v: any) => copy(v));
    cat.save.mockImplementation(async (v: any) => {
      const next = copy(v);
      if (beforeCatalogSave) await beforeCatalogSave();
      if (failCatalog) throw new Error('catalog write failed');
      plugins = plugins.map((x) => (x.id === next.id ? next : x));
      return copy(next);
    });
    cat.remove.mockImplementation(async (v: any) => {
      plugins = plugins.filter((x) => x.id !== v.id);
      return copy(v);
    });
    repo.findOne.mockImplementation(async (o: any) =>
      hydrate(rows.find((x) => matches(x, o.where)) ?? null, o),
    );
    repo.find.mockImplementation(async (o: any) =>
      rows.filter((x) => matches(x, o.where)).map((x) => hydrate(x, o)),
    );
    repo.count.mockImplementation(
      async (o: any) => rows.filter((x) => matches(x, o.where)).length,
    );
    repo.create.mockImplementation((v: any) => ({ enabled: true, ...copy(v) }));
    repo.save.mockImplementation(async (v: any) => {
      const next = copy(v);
      delete next.plugin;
      delete next.store;
      if (beforeInstallSave) await beforeInstallSave();
      if (failInsert) throw failInsert;
      next.id ??= `new-${++seq}`;
      const n = rows.findIndex((x) => x.id === next.id);
      if (n < 0) rows.push(next);
      else rows[n] = next;
      return { ...copy(v), id: next.id };
    });
    repo.update.mockImplementation(async (w: any, v: any) => {
      const r = rows.find((x) => matches(x, w));
      if (!r) return { affected: 0 };
      Object.assign(r, copy(v));
      return { affected: 1 };
    });
    repo.remove.mockImplementation(async (v: any) => {
      rows = rows.filter((x) => x.id !== v.id);
      return v;
    });
    manager.findOne.mockImplementation(async (e: any, o: any) => {
      const n = typeof e === 'string' ? e : e.name;
      return n === 'Store'
        ? copy(stores.find((x) => matches(x, o.where)) ?? null)
        : n === 'Plugin'
          ? cat.findOne(o)
          : repo.findOne(o);
    });
    manager.count.mockImplementation(
      async (e: any, o: any) =>
        (e === 'WebhookEvent' ? events : rows).filter((x) =>
          matches(x, o.where),
        ).length,
    );
    manager.getRepository.mockImplementation((e: any) =>
      e === Plugin ? cat : repo,
    );
    manager.transaction.mockImplementation((fn: any) => {
      const work = queue.then(async () => {
        const snap = copy({ plugins, rows });
        inTx = true;
        try {
          const r = await fn(manager);
          if (failCommit) throw new Error('commit failed');
          return r;
        } catch (e) {
          plugins = snap.plugins;
          rows = snap.rows;
          throw e;
        } finally {
          inTx = false;
        }
      });
      queue = work.catch(() => {});
      return work;
    });
    for (const k of ['select', 'from', 'where', 'andWhere', 'update', 'set'])
      qb[k].mockReturnValue(qb);
    let target = p,
      enabledOnly = false;
    qb.where.mockImplementation((_sql: any, v: any) => {
      target = v.id;
      enabledOnly = false;
      return qb;
    });
    qb.andWhere.mockImplementation(() => {
      enabledOnly = true;
      return qb;
    });
    qb.getRawMany.mockImplementation(async () =>
      rows
        .filter((x) => x.plugin_id === target && (!enabledOnly || x.enabled))
        .map((x) => ({ storeId: x.store_id })),
    );
    qb.execute.mockImplementation(async () => {
      if (failDisable) throw new Error('disable failed');
      let n = 0;
      for (const x of rows)
        if (x.plugin_id === target && (!enabledOnly || x.enabled)) {
          x.enabled = false;
          n++;
        }
      return { affected: n };
    });
    manager.createQueryBuilder.mockReturnValue(qb);
    store.findOne.mockImplementation(async (id: any) =>
      copy(stores.find((x) => x.id === id) ?? null),
    );
    team.validateStoreAccess.mockImplementation(async () => permission);
    notify.sendToStores.mockResolvedValue(undefined);
    audit.record.mockResolvedValue(undefined);
    catalog = new PluginService(cat, notify as any);
    installed = new InstalledPluginService(
      repo,
      store as any,
      notify as any,
      audit as any,
      team as any,
    );
  });
  it('PL-01 disable writes catalog and installed states in one transaction, scoped to plugin', async () => {
    put(a, p, i);
    put(b, q, j);
    await activate(false);
    expect(P().is_active).toBe(false);
    expect(I().enabled).toBe(false);
    expect(J().enabled).toBe(true);
    expect(manager.transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(Plugin, {
      where: { id: p },
      lock: { mode: 'pessimistic_write' },
    });
  });
  it('PL-02 failed bulk disable rejects and preserves both states', async () => {
    put();
    failDisable = true;
    await expect(activate(false)).rejects.toThrow('disable failed');
    expect(P().is_active).toBe(true);
    expect(I().enabled).toBe(true);
    noSide();
  });
  it('PL-03 failed catalog write rolls back local disables', async () => {
    put();
    failCatalog = true;
    await expect(activate(false)).rejects.toThrow('catalog write failed');
    expect(P().is_active).toBe(true);
    expect(I().enabled).toBe(true);
    noSide();
  });
  it('PL-04 failed commit rolls back both states and side effects', async () => {
    put();
    failCommit = true;
    await expect(activate(false)).rejects.toThrow('commit failed');
    expect(P().is_active).toBe(true);
    expect(I().enabled).toBe(true);
    noSide();
  });
  it('PL-05 notify only enabled affected stores once and after commit', async () => {
    put(a, p, i);
    put(a, p, j);
    put(b, p, 'disabled', false);
    const observed: boolean[] = [];
    notify.sendToStores.mockImplementation(async () => {
      observed.push(inTx);
    });
    await activate(false);
    expect(observed).toEqual([false]);
    expect(notify.sendToStores).toHaveBeenCalledTimes(1);
    expect(notify.sendToStores.mock.calls[0][0]).toEqual([a]);
    await activate(false);
    expect(notify.sendToStores).toHaveBeenCalledTimes(1);
  });
  it('PL-06 failed notification does not undo committed state', async () => {
    put();
    notify.sendToStores.mockRejectedValue(new Error('notify failed'));
    await activate(false);
    expect(P().is_active).toBe(false);
    expect(I().enabled).toBe(false);
  });
  it('PL-07 archive disables both levels', async () => {
    put();
    await archive(true);
    expect(P()).toMatchObject({ is_active: false, is_archived: true });
    expect(I().enabled).toBe(false);
  });
  it('PL-08 archived plugin cannot be activated', async () => {
    P().is_archived = true;
    P().is_active = false;
    await expect(activate(true)).rejects.toBeInstanceOf(ConflictException);
    expect(P().is_active).toBe(false);
  });
  it('PL-09 restore does not activate legacy archived active plugin', async () => {
    P().is_archived = true;
    put();
    await archive(false);
    expect(P()).toMatchObject({ is_active: false, is_archived: false });
    expect(I().enabled).toBe(false);
  });
  it('PL-10 global reactivation does not reenable local installations', async () => {
    P().is_active = false;
    put(a, p, i, false);
    await activate(true);
    expect(P().is_active).toBe(true);
    expect(I().enabled).toBe(false);
  });
  it.each([{ is_active: false }, { is_archived: true }])(
    'PL-11 install unavailable catalog %p rejected',
    async (v) => {
      Object.assign(P(), v);
      await expect(add()).rejects.toBeInstanceOf(ConflictException);
      noInsert();
    },
  );
  it('PL-12 install missing plugin rejected', async () => {
    plugins = [];
    await expect(add()).rejects.toBeInstanceOf(NotFoundException);
    noInsert();
  });
  it.each([{ is_active: false }, { is_archived: true }])(
    'PL-13 local enable unavailable catalog %p rejected',
    async (v) => {
      Object.assign(P(), v);
      put(a, p, i, false);
      await expect(patch({ enabled: true })).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(I().enabled).toBe(false);
      noSide();
    },
  );
  it('PL-14 disabled legacy installation can be edited or removed', async () => {
    P().is_active = false;
    put(a, p, i, false);
    await patch({ config: { mode: 'repair' } });
    expect(I().config).toEqual({ mode: 'repair' });
    await installed.remove(i, owner);
    expect(rows).toHaveLength(0);
  });
  it('PL-15 install requests store then plugin lock before mutation', async () => {
    await add();
    expect(manager.findOne.mock.calls.slice(0, 2)).toEqual([
      [Store, { where: { id: a }, lock: { mode: 'pessimistic_write' } }],
      [Plugin, { where: { id: p }, lock: { mode: 'pessimistic_write' } }],
    ]);
    expect(manager.transaction).toHaveBeenCalledTimes(1);
  });
  it('PL-16 parallel same tenant installs create only one row', async () => {
    const r = await Promise.allSettled([add(), add()]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(rows).toHaveLength(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });
  it('PL-17 different tenants can install same plugin', async () => {
    await Promise.all([add(a), add(b)]);
    expect(rows).toHaveLength(2);
  });
  it('PL-18 database unique violation is 409', async () => {
    failInsert = { code: '23505' };
    await expect(add()).rejects.toBeInstanceOf(ConflictException);
    expect(rows).toHaveLength(0);
    noSide();
  });
  it('PL-19 failed installation commit sends no notification/audit', async () => {
    failCommit = true;
    await expect(add()).rejects.toThrow('commit failed');
    expect(rows).toHaveLength(0);
    noSide();
  });
  it('PL-20 notification failure after install still returns success and attempts audit', async () => {
    notify.sendToStores.mockRejectedValue(new Error('notify failed'));
    await add();
    expect(rows).toHaveLength(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });
  it('PL-21 generic system upsert cannot activate unavailable catalog', async () => {
    P().is_active = false;
    put(a, p, i, false);
    await expect(upsert()).rejects.toBeInstanceOf(ConflictException);
    expect(I().enabled).toBe(false);
    noSide();
  });
  it('PL-22 generic system upsert refuses ambiguous legacy installations', async () => {
    put(a, p, i);
    put(a, p, j);
    await expect(upsert()).rejects.toBeInstanceOf(ConflictException);
    expect(I().config).toEqual({ mode: 'old' });
  });
  it('PL-23 parallel system upserts do not duplicate', async () => {
    await Promise.all([upsert(), upsert()]);
    expect(rows).toHaveLength(1);
    expect(rows[0].config).toEqual({ mode: 'system' });
  });
  it('PL-24 technical identifier cannot change', async () => {
    await expect(
      catalog.update(p, { identifier: 'stripe-payment' }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(P().identifier).toBe('test-plugin');
  });
  it('PL-25 category cannot change while installed', async () => {
    put();
    await expect(
      catalog.update(p, { category: 'payment' }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(P().category).toBe('other');
  });
  it('PL-26 category cannot change with webhook history', async () => {
    events.push({ plugin_id: p });
    await expect(
      catalog.update(p, { category: 'payment' }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('PL-27 unused category and metadata remain editable', async () => {
    await catalog.update(p, { category: 'marketing', name: 'Updated' }, admin);
    expect(P()).toMatchObject({ name: 'Updated', category: 'marketing' });
  });
  it.each(['installation', 'history'])(
    'PL-28 referenced catalog cannot be deleted (%s)',
    async (k) => {
      if (k === 'installation') put();
      else events.push({ plugin_id: p });
      await expect(catalog.remove(p, admin)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(P()).not.toBeUndefined();
    },
  );
  it('PL-29 unused catalog can be deleted', async () => {
    await catalog.remove(p, admin);
    expect(P()).toBeUndefined();
  });
  it('PL-30 Stripe binding cannot be deleted through uninstall', async () => {
    P().identifier = 'stripe-payment';
    put(a, p, i, true, { destinationAccountId: 'acct_Test' });
    await expect(installed.remove(i, owner)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(I()).not.toBeUndefined();
    noSide();
  });
  it('PL-31 legacy store Stripe binding also prevents uninstall', async () => {
    P().identifier = 'stripe-payment';
    stores[0].stripe_account_id = 'acct_Test';
    put();
    await expect(installed.remove(i, owner)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(I()).not.toBeUndefined();
    noSide();
  });
  it('PL-32 unconnected Stripe installation can be removed', async () => {
    P().identifier = 'stripe-payment';
    put();
    await installed.remove(i, owner);
    expect(rows).toHaveLength(0);
  });
  it('PL-33 failed local update commit restores state', async () => {
    put();
    failCommit = true;
    await expect(patch({ enabled: false })).rejects.toThrow('commit failed');
    expect(I().enabled).toBe(true);
    noSide();
  });
  it('PL-34 failed uninstall commit restores installation', async () => {
    put();
    failCommit = true;
    await expect(installed.remove(i, owner)).rejects.toThrow('commit failed');
    expect(I()).not.toBeUndefined();
    noSide();
  });
  it('PL-35 metadata update cannot undo concurrent deactivation', async () => {
    put();
    const g = gate();
    beforeCatalogSave = g.wait;
    const disable = activate(false);
    await g.entered;
    beforeCatalogSave = undefined;
    const edit = catalog.update(p, { name: 'New' }, admin);
    const both = Promise.all([disable, edit]);
    try {
      await tick();
    } finally {
      g.release();
    }
    await both;
    expect(P()).toMatchObject({ is_active: false, name: 'New' });
    expect(I().enabled).toBe(false);
  });
  it('PL-36 concurrent config edit and toggle preserve both changes', async () => {
    put();
    const g = gate();
    beforeInstallSave = g.wait;
    const edit = patch({ config: { mode: 'new' } });
    await g.entered;
    beforeInstallSave = undefined;
    const disable = patch({ enabled: false });
    const both = Promise.all([edit, disable]);
    try {
      await tick();
    } finally {
      g.release();
    }
    await both;
    expect(I()).toMatchObject({ enabled: false, config: { mode: 'new' } });
  });
  it('PL-37 install already in progress is included in later global disable', async () => {
    const g = gate();
    beforeInstallSave = g.wait;
    const creation = add();
    await g.entered;
    const disable = activate(false);
    const both = Promise.all([creation, disable]);
    try {
      await tick();
    } finally {
      g.release();
    }
    await both;
    expect(P().is_active).toBe(false);
    expect(rows[0].enabled).toBe(false);
  });
  it('PL-38 install after pending disable cannot become enabled', async () => {
    const g = gate();
    beforeCatalogSave = g.wait;
    const disable = activate(false);
    await g.entered;
    const creation = add();
    const both = Promise.allSettled([disable, creation]);
    try {
      await tick();
    } finally {
      g.release();
    }
    const result = await both;
    expect(result[0].status).toBe('fulfilled');
    expect(result[1].status).toBe('rejected');
    expect(rows).toHaveLength(0);
  });
  it('PL-39 permission recheck before commit denies a revoked actor', async () => {
    put();
    let calls = 0;
    team.validateStoreAccess.mockImplementation(async () => ++calls === 1);
    await expect(patch({ enabled: false })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(I().enabled).toBe(true);
    noSide();
  });
  it('PL-40 ordinary duplicate install still rejects with existing API status', async () => {
    put();
    await expect(add()).rejects.toBeInstanceOf(BadRequestException);
    expect(rows).toHaveLength(1);
    noSide();
  });
  it('PL-41 reactivation clears legacy enabled installations before publishing active catalog', async () => {
    P().is_active = false;
    put();
    await activate(true);
    expect(P().is_active).toBe(true);
    expect(I().enabled).toBe(false);
  });
  it('PL-42 local update uses same store then catalog lock order as Stripe onboarding', async () => {
    put();
    await patch({ enabled: false });
    expect(manager.findOne.mock.calls.slice(0, 2)).toEqual([
      [Store, { where: { id: a }, lock: { mode: 'pessimistic_write' } }],
      [Plugin, { where: { id: p }, lock: { mode: 'pessimistic_write' } }],
    ]);
  });
  it('PL-43 foreign key conflict during catalog deletion becomes 409', async () => {
    cat.remove.mockRejectedValue({ code: '23503' });
    await expect(catalog.remove(p, admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(P()).not.toBeUndefined();
  });
  it('PL-44 store disappeared before write cannot install', async () => {
    stores = [];
    await expect(add()).rejects.toBeInstanceOf(NotFoundException);
    noInsert();
  });
  it('PL-45 permission revoked after initial install check blocks write', async () => {
    let calls = 0;
    team.validateStoreAccess.mockImplementation(async () => ++calls === 1);
    await expect(add()).rejects.toBeInstanceOf(ForbiddenException);
    noInsert();
  });
  it('PL-46 stale config update cannot reenable globally disabled installation', async () => {
    put();
    const g = gate();
    beforeCatalogSave = g.wait;
    const disable = activate(false);
    await g.entered;
    const edit = patch({ config: { mode: 'new' } });
    const both = Promise.all([disable, edit]);
    try {
      await tick();
    } finally {
      g.release();
    }
    await both;
    expect(P().is_active).toBe(false);
    expect(I()).toMatchObject({ enabled: false, config: { mode: 'new' } });
  });
});
