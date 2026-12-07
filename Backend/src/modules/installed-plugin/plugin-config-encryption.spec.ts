import { randomBytes, randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import {
  pluginConfigKeyring,
  readPluginConfig,
  rekeyPluginConfig,
  writePluginConfig,
} from './plugin-config-encryption';

describe('installed plugin configuration storage', () => {
  const keys = {
    earlier: randomBytes(32).toString('base64url'),
    later: randomBytes(32).toString('base64url'),
  };
  const earlier = pluginConfigKeyring('earlier', JSON.stringify(keys))!;
  const later = pluginConfigKeyring('later', JSON.stringify(keys))!;
  const legacy = {
    arbitraryName: 'synthetic secret',
    nested: [{ url: 'https://example.test' }],
  };
  const row = {
    id: randomUUID(),
    store_id: randomUUID(),
    plugin_id: randomUUID(),
    config: legacy as unknown,
  };

  it('authenticates row, tenant and plugin and uses a new nonce for every write', () => {
    const first = writePluginConfig(row, legacy, earlier);
    const second = writePluginConfig(row, legacy, earlier);
    expect(first).not.toEqual(second);
    expect(JSON.stringify(first)).not.toContain(legacy.arbitraryName);
    const stored = { ...row, config: first };
    expect(readPluginConfig(stored, earlier)).toEqual(legacy);
    expect(
      readPluginConfig(
        { ...stored, store_id: stored.store_id.toUpperCase() },
        earlier,
      ),
    ).toEqual(legacy);
    for (const field of ['id', 'store_id', 'plugin_id']) {
      expect(() =>
        readPluginConfig({ ...stored, [field]: randomUUID() }, earlier),
      ).toThrow(ServiceUnavailableException);
    }
    expect(() =>
      readPluginConfig(
        {
          ...stored,
          config: { ...first, tag: randomBytes(16).toString('base64url') },
        },
        earlier,
      ),
    ).toThrow(ServiceUnavailableException);
    const wrong = pluginConfigKeyring(
      'earlier',
      JSON.stringify({ earlier: keys.later }),
    );
    expect(() => readPluginConfig(stored, wrong)).toThrow(
      ServiceUnavailableException,
    );
  });

  it('migrates legacy data and rotates keys idempotently; removing an old key closes old records', () => {
    const migrated = { ...row, config: rekeyPluginConfig(row, earlier) };
    expect(rekeyPluginConfig(migrated, earlier)).toBe(migrated.config);
    const rotated = { ...row, config: rekeyPluginConfig(migrated, later) };
    expect(rotated.config).not.toEqual(migrated.config);
    const newOnly = pluginConfigKeyring(
      'later',
      JSON.stringify({ later: keys.later }),
    );
    expect(readPluginConfig(rotated, newOnly)).toEqual(legacy);
    expect(() => readPluginConfig(migrated, newOnly)).toThrow(
      ServiceUnavailableException,
    );
    expect(() => pluginConfigKeyring('invalid', JSON.stringify(keys))).toThrow(
      'Invalid PLUGIN_CONFIG',
    );
    expect(() =>
      pluginConfigKeyring('earlier', '{"earlier":"not-a-32-byte-key"}'),
    ).toThrow('Invalid PLUGIN_CONFIG');
  });
});
