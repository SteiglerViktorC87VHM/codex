import { MoreThan, type DataSource } from 'typeorm';
import { InstalledPlugin } from '../modules/installed-plugin/entities/installed-plugin.entity';
import {
  pluginConfigKeyring,
  rekeyPluginConfig,
} from '../modules/installed-plugin/plugin-config-encryption';

export async function rekeyPluginConfigs(source: DataSource, apply: boolean) {
  const keys = pluginConfigKeyring();
  if (!keys)
    throw new Error(
      'Configure the plugin keyring before running this command.',
    );

  // A session lock excludes another migration/rotation. Row locks exclude
  // concurrent configuration updates from current application versions.
  const runner = source.createQueryRunner();
  try {
    const lock: { locked: boolean }[] = await runner.query(
      'SELECT pg_try_advisory_lock(1764100008) AS locked',
    );
    if (!lock[0]?.locked)
      throw new Error('Another plugin configuration migration is active.');
    try {
      const counts = { scanned: 0, pending: 0 };
      let cursor: string | undefined;
      for (;;) {
        await runner.startTransaction();
        try {
          const rows = await runner.manager.find(InstalledPlugin, {
            ...(cursor ? { where: { id: MoreThan(cursor) } } : {}),
            order: { id: 'ASC' },
            take: 100,
            ...(apply ? { lock: { mode: 'pessimistic_write' } } : {}),
          });
          for (const row of rows) {
            const config = rekeyPluginConfig(row, keys);
            counts.scanned++;
            if (config === row.config) continue;
            counts.pending++;
            if (apply) {
              row.config = config;
              await runner.manager.save(row);
            }
          }
          await runner.commitTransaction();
          if (rows.length === 0) return counts;
          cursor = rows.at(-1)?.id;
        } catch (error) {
          if (runner.isTransactionActive) await runner.rollbackTransaction();
          throw error;
        }
      }
    } finally {
      await runner.query('SELECT pg_advisory_unlock(1764100008)');
    }
  } finally {
    await runner.release();
  }
}
