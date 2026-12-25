import { BadRequestException } from '@nestjs/common';
import { PluginService } from './plugin.service';
import { InstalledPluginService } from '../installed-plugin/installed-plugin.service';

// The same suite runs before and after the production patch. No DB or provider
// credentials are needed; persistence is replaced by in-memory spies.
const storeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const pluginId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const installId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const admin = { userId: 'admin', role: 'admin' };
const owner = { userId: 'owner', role: 'store_owner' };
const field = (patch: any = {}) => ({
  name: 'apiKey',
  label: 'API kulcs',
  type: 'password',
  ...patch,
});
const apiManifest = (fields: any = []) => ({ authType: 'API_KEY', fields });
const oauthManifest = (actionUrl: any) => ({ authType: 'OAUTH', actionUrl });
const metadata = (ui_manifest: any) => ({
  name: 'Test integration',
  identifier: 'test-plugin',
  version: '1.0',
  sdk_version: '1.0',
  category: 'other',
  ui_manifest,
});
const installDto = (config: any) => ({
  store_id: storeId,
  plugin_id: pluginId,
  enabled: true,
  config,
});
const nested = (levels: number) => {
  let result: any = 1;
  for (let i = 0; i < levels; i++) result = { child: result };
  return result;
};
const wide = (n: number) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`key${i}`, i]));

// Construct special values lazily; Jest does not have to serialize them as test names.
const invalidConfig: { label: string; value: () => any }[] = [
  { label: 'null', value: () => null },
  { label: 'array root', value: () => [] },
  { label: 'string root', value: () => 'secret' },
  { label: 'number root', value: () => 4 },
  { label: 'boolean root', value: () => true },
  { label: 'Date root', value: () => new Date() },
  { label: 'NaN', value: () => ({ amount: NaN }) },
  { label: 'Infinity', value: () => ({ amount: Infinity }) },
  { label: 'undefined nested value', value: () => ({ mode: undefined }) },
  { label: 'function nested value', value: () => ({ mode: () => 1 }) },
  { label: 'BigInt nested value', value: () => ({ mode: BigInt(1) }) },
  { label: 'sparse array', value: () => ({ mode: Array(2) }) },
  { label: 'Date nested value', value: () => ({ mode: new Date() }) },
  {
    label: 'cycle',
    value: () => {
      const v: any = {};
      v.self = v;
      return v;
    },
  },
  {
    label: 'accessor',
    value: () =>
      Object.defineProperty({}, 'secret', {
        enumerable: true,
        get: () => 'secret',
      }),
  },
  {
    label: 'prototype key',
    value: () => JSON.parse('{"__proto__":{"polluted":true}}'),
  },
  {
    label: 'nested constructor key',
    value: () =>
      JSON.parse('{"data":{"constructor":{"prototype":{"polluted":true}}}}'),
  },
  { label: 'nested prototype key', value: () => ({ data: { prototype: {} } }) },
  { label: 'NUL in string', value: () => ({ mode: 'a\u0000b' }) },
  { label: 'unpaired high surrogate', value: () => ({ mode: '\ud800' }) },
  { label: 'unpaired low surrogate', value: () => ({ mode: '\udc00' }) },
  { label: 'empty key', value: () => ({ '': 'x' }) },
  { label: 'control character in key', value: () => ({ 'a\n': 1 }) },
  { label: 'oversized key', value: () => ({ ['x'.repeat(129)]: 1 }) },
  { label: 'oversized string', value: () => ({ mode: 'x'.repeat(8193) }) },
  { label: 'excessive depth', value: () => nested(9) },
  { label: 'excessive node count', value: () => wide(1000) },
  {
    label: 'excessive UTF-8 bytes',
    value: () =>
      Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [`key${i}`, 'é'.repeat(4096)]),
      ),
  },
];
const badManifests: { label: string; value: () => any }[] = [
  { label: 'missing auth type', value: () => ({}) },
  { label: 'unknown auth type', value: () => ({ authType: 'OTHER' }) },
  { label: 'missing fields', value: () => ({ authType: 'API_KEY' }) },
  { label: 'nonarray fields', value: () => apiManifest({}) },
  { label: 'null field', value: () => apiManifest([null]) },
  { label: 'empty name', value: () => apiManifest([field({ name: '' })]) },
  { label: 'invalid name', value: () => apiManifest([field({ name: 'x.y' })]) },
  {
    label: 'reserved prototype name',
    value: () => apiManifest([field({ name: '__proto__' })]),
  },
  {
    label: 'reserved account name',
    value: () => apiManifest([field({ name: 'destinationAccountId' })]),
  },
  { label: 'duplicate names', value: () => apiManifest([field(), field()]) },
  { label: 'empty label', value: () => apiManifest([field({ label: ' ' })]) },
  {
    label: 'label wrong type',
    value: () => apiManifest([field({ label: 42 })]),
  },
  {
    label: 'unsupported input type',
    value: () => apiManifest([field({ type: 'file' })]),
  },
  {
    label: 'invalid tooltip',
    value: () => apiManifest([field({ tooltip: 3 })]),
  },
  {
    label: 'oversized tooltip',
    value: () => apiManifest([field({ tooltip: 'x'.repeat(501) })]),
  },
  {
    label: 'extra field property',
    value: () => apiManifest([field({ onChange: 'x' })]),
  },
  {
    label: 'too many fields',
    value: () =>
      apiManifest(
        Array.from({ length: 65 }, (_, i) => field({ name: `field${i}` })),
      ),
  },
  {
    label: 'conflicting API_KEY action',
    value: () => ({ ...apiManifest(), actionUrl: '/stripe/connect' }),
  },
  { label: 'missing OAuth action', value: () => ({ authType: 'OAUTH' }) },
  { label: 'empty OAuth action', value: () => oauthManifest('') },
  { label: 'script scheme', value: () => oauthManifest('javascript:alert(1)') },
  { label: 'data scheme', value: () => oauthManifest('data:text/html,test') },
  {
    label: 'scheme relative URL',
    value: () => oauthManifest('//example.invalid/connect'),
  },
  {
    label: 'insecure remote HTTP',
    value: () => oauthManifest('http://example.invalid/connect'),
  },
  {
    label: 'embedded credentials',
    value: () => oauthManifest('https://user:pass@example.invalid/connect'),
  },
  {
    label: 'preexisting query',
    value: () => oauthManifest('https://example.invalid/connect?storeId=other'),
  },
  {
    label: 'fragment',
    value: () => oauthManifest('https://example.invalid/connect#x'),
  },
  {
    label: 'backslash',
    value: () => oauthManifest('/\\example.invalid/connect'),
  },
  { label: 'dot segment', value: () => oauthManifest('/stripe/../connect') },
  {
    label: 'conflicting OAuth fields',
    value: () => ({ ...oauthManifest('/stripe/connect'), fields: [] }),
  },
];

describe('Plugin configuration and UI manifest validation (real services; mock persistence)', () => {
  let catalog: PluginService,
    installed: InstalledPluginService,
    plugin: any,
    row: any;
  const catalogRepo: any = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
  };
  const repo: any = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    manager: { query: jest.fn(), findOne: jest.fn() },
  };
  const notify: any = { sendToStores: jest.fn() };
  const audit: any = { record: jest.fn() };
  const store: any = { findOne: jest.fn() };
  const team: any = { validateStoreAccess: jest.fn() };
  const noInstallWrite = () => {
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(notify.sendToStores).not.toHaveBeenCalled();
  };
  beforeEach(() => {
    jest.resetAllMocks();
    plugin = {
      id: pluginId,
      ...metadata(apiManifest()),
      is_active: true,
      is_archived: false,
    };
    row = {
      id: installId,
      store_id: storeId,
      plugin_id: pluginId,
      enabled: true,
      config: { mode: 'old' },
      plugin,
    };
    catalogRepo.create.mockImplementation((v: any) => ({ id: pluginId, ...v }));
    catalogRepo.save.mockImplementation(async (v: any) => v);
    catalogRepo.findOne.mockResolvedValue(plugin);
    repo.create.mockImplementation((v: any) => ({ id: installId, ...v }));
    repo.save.mockImplementation(async (v: any) => ({
      ...v,
      enabled: v.enabled === undefined ? true : v.enabled,
    }));
    repo.findOne.mockImplementation(async (o: any) =>
      o.where.id ? row : null,
    );
    repo.update.mockResolvedValue({ affected: 1 });
    repo.manager.findOne.mockImplementation(async (entity: any) =>
      entity.name === 'Store' ? { id: storeId } : plugin,
    );
    repo.manager.getRepository = () => repo;
    repo.manager.transaction = async (fn: any) => fn(repo.manager);
    repo.count = jest.fn().mockResolvedValue(0);
    catalogRepo.manager = {
      transaction: async (fn: any) => fn(catalogRepo.manager),
      findOne: (_entity: any, opts: any) => catalogRepo.findOne(opts),
      getRepository: () => catalogRepo,
      count: async () => 0,
    };
    store.findOne.mockResolvedValue({ id: storeId });
    team.validateStoreAccess.mockResolvedValue(true);
    catalog = new PluginService(catalogRepo, notify);
    installed = new InstalledPluginService(repo, store, notify, audit, team);
  });
  it.each(invalidConfig)(
    'PV-01 install rejects $label without writing',
    async ({ value }) => {
      await expect(
        installed.create(installDto(value()), owner),
      ).rejects.toBeInstanceOf(BadRequestException);
      noInstallWrite();
    },
  );
  it.each(['false', 0, null, {}, []])(
    'PV-02 install rejects nonboolean enabled %p',
    async (enabled) => {
      await expect(
        installed.create({ ...installDto({}), enabled } as any, owner),
      ).rejects.toBeInstanceOf(BadRequestException);
      noInstallWrite();
    },
  );
  it.each([null, [], 'bad', { amount: NaN }, JSON.parse('{"__proto__":{}}')])(
    'PV-03 patch rejects malformed config %p',
    async (config) => {
      await expect(
        installed.update(installId, { config }, owner),
      ).rejects.toBeInstanceOf(BadRequestException);
      noInstallWrite();
    },
  );
  it.each(['true', 1, null])(
    'PV-04 patch rejects nonboolean enabled %p',
    async (enabled) => {
      await expect(
        installed.update(installId, { enabled } as any, owner),
      ).rejects.toBeInstanceOf(BadRequestException);
      noInstallWrite();
    },
  );
  it.each([null, [], 'bad'])(
    'PV-05 patch rejects invalid DTO %p',
    async (dto) => {
      await expect(
        installed.update(installId, dto as any, owner),
      ).rejects.toBeInstanceOf(BadRequestException);
      noInstallWrite();
    },
  );
  it.each([null, [], { amount: Infinity }])(
    'PV-06 generic system upsert rejects malformed config %p',
    async (config) => {
      await expect(
        installed.upsertSystemPlugin(storeId, 'test-plugin', config),
      ).rejects.toBeInstanceOf(BadRequestException);
      noInstallWrite();
    },
  );
  it('PV-07 generic system upsert rejects invalid store before lookup', async () => {
    await expect(
      installed.upsertSystemPlugin(undefined as any, 'test-plugin', {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.manager.findOne).not.toHaveBeenCalled();
    noInstallWrite();
  });
  it.each(badManifests)(
    'PV-08 catalog create rejects $label',
    async ({ value }) => {
      await expect(
        catalog.create(metadata(value()) as any, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(catalogRepo.save).not.toHaveBeenCalled();
    },
  );
  it.each([
    apiManifest([field(), field()]),
    oauthManifest('javascript:alert(1)'),
    { authType: 'API_KEY', fields: 'bad' },
  ])(
    'PV-09 catalog patch rejects malformed manifest %p',
    async (ui_manifest) => {
      await expect(
        catalog.update(pluginId, { ui_manifest } as any, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(catalogRepo.save).not.toHaveBeenCalled();
    },
  );
  it.each([
    apiManifest(),
    apiManifest([
      field({ tooltip: '' }),
      field({ name: 'blockId', label: 'Számlatömb', type: 'number' }),
    ]),
    oauthManifest('/stripe/connect'),
    oauthManifest('http://localhost:3000/stripe/connect'),
    oauthManifest('https://example.invalid/connect'),
    null,
  ])('PV-10 supported manifest %p preserved', async (ui_manifest) => {
    const result = await catalog.create(metadata(ui_manifest) as any, admin);
    expect(result.ui_manifest).toEqual(ui_manifest);
  });
  it('PV-11 empty config and enabled false are accepted', async () => {
    const result = await installed.create(
      { ...installDto({}), enabled: false },
      owner,
    );
    expect(result).toMatchObject({ config: {}, enabled: false });
  });
  it('PV-12 omitted config remains compatible', async () => {
    const result = await installed.create(
      { store_id: storeId, plugin_id: pluginId },
      owner,
    );
    expect(result.enabled).toBe(true);
  });
  it('PV-13 nested JSON and international text are preserved', async () => {
    const config = {
      mode: 'Árvíztűrő 😃',
      options: [true, null, 2.5, { enabled: false }],
      empty: '',
    };
    const result = await installed.create(installDto(config), owner);
    expect(result.config).toEqual(config);
  });
  it('PV-14 valid config patch keeps binding', async () => {
    const config = { apiKey: 'test-only', blockId: '12' };
    const result = await installed.update(installId, { config }, owner);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        store_id: storeId,
        plugin_id: pluginId,
        config,
      }),
    );
    expect(result).toMatchObject({
      store_id: storeId,
      plugin_id: pluginId,
      config: { blockId: '12' },
      configuredSecrets: ['apiKey'],
    });
    expect(result.config).not.toHaveProperty('apiKey');
  });
  it('PV-15 generic system upsert remains compatible', async () => {
    const result = await installed.upsertSystemPlugin(storeId, 'test-plugin', {
      mode: 'test',
    });
    expect(result).toMatchObject({
      store_id: storeId,
      plugin_id: pluginId,
      config: { mode: 'test' },
      enabled: true,
    });
  });
  it('PV-16 existing Stripe destination cannot be supplied at creation', async () => {
    await expect(
      installed.create(
        installDto({ destinationAccountId: 'acct_Test' }),
        owner,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    noInstallWrite();
  });
  it('PV-17 existing Stripe destination cannot be supplied at patch', async () => {
    await expect(
      installed.update(
        installId,
        { config: { destinationAccountId: 'acct_Test' } },
        owner,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    noInstallWrite();
  });
  it('PV-18 metadata-only edit does not invalidate an existing legacy manifest', async () => {
    plugin.ui_manifest = { authType: 'legacy' };
    const result = await catalog.update(
      pluginId,
      { name: 'Updated name' },
      admin,
    );
    expect(result.ui_manifest).toEqual({ authType: 'legacy' });
  });
  it('PV-19 disabled legacy installation remains manageable without changing malformed config', async () => {
    row.config = null;
    const result = await installed.update(installId, { enabled: false }, owner);
    expect(result).toMatchObject({ enabled: false, config: null });
  });
});
