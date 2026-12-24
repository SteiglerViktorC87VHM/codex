import { isDeepStrictEqual } from 'node:util';
import type { DataSource, EntityManager } from 'typeorm';
import { auditMetadata } from '../modules/audit-log/audit-metadata';
import { webhookAuditPayload } from '../modules/webhook-event/webhook-audit';
import source from './migration-data-source';

type Counts = { pluginAudit: number; webhook: number };
type Row = {
  id: string;
  entityType: string;
  contents: Record<string, unknown>;
};

async function scan(
  manager: EntityManager,
  table: 'audit_logs' | 'webhook_events',
  apply: boolean,
): Promise<number> {
  const audit = table === 'audit_logs';
  const column = audit ? 'metadata' : 'payload';
  const kind = audit ? '"entityType"' : "''";
  let cursor: string | null = null;
  let changed = 0;
  while (true) {
    const rows: Row[] = await manager.query(
      `SELECT id, ${kind} AS "entityType", ${column} AS contents FROM ${table}
       WHERE ($1::uuid IS NULL OR id > $1)
       ORDER BY id LIMIT 500`,
      [cursor],
    );
    if (rows.length === 0) return changed;
    for (const row of rows) {
      const replacement = audit
        ? auditMetadata(row.entityType, row.contents)
        : webhookAuditPayload(row.contents);
      if (isDeepStrictEqual(row.contents, replacement)) continue;
      changed += 1;
      if (apply) {
        await manager.query(
          `UPDATE ${table} SET ${column} = $1::jsonb WHERE id = $2`,
          [JSON.stringify(replacement), row.id],
        );
      }
    }
    cursor = rows[rows.length - 1].id;
  }
}

async function redact(
  dataSource: DataSource,
  expected?: { database: string; counts: Counts },
) {
  return dataSource.transaction('REPEATABLE READ', async (manager) => {
    if (!expected) await manager.query('SET TRANSACTION READ ONLY');
    const [{ database }]: { database: string }[] = await manager.query(
      'SELECT current_database() AS database',
    );
    if (expected && expected.database !== database)
      throw new Error('Database confirmation does not match.');
    const counts = {
      pluginAudit: await scan(manager, 'audit_logs', Boolean(expected)),
      webhook: await scan(manager, 'webhook_events', Boolean(expected)),
    };
    if (expected && !isDeepStrictEqual(counts, expected.counts)) {
      throw new Error(
        'Redaction counts differ from the confirmed preview. All changes were rolled back.',
      );
    }
    return counts;
  });
}

async function main(args: string[]) {
  let expected: { database: string; counts: Counts } | undefined;
  if (args.length) {
    const [flag, database, audit, webhook] = args;
    if (
      args.length !== 4 ||
      flag !== '--apply' ||
      !database ||
      !/^\d+$/.test(audit) ||
      !/^\d+$/.test(webhook) ||
      !Number.isSafeInteger(Number(audit)) ||
      !Number.isSafeInteger(Number(webhook))
    ) {
      throw new Error(
        'Preview with no arguments. Apply with --apply DATABASE PLUGIN_AUDIT_COUNT WEBHOOK_COUNT.',
      );
    }
    expected = {
      database,
      counts: { pluginAudit: Number(audit), webhook: Number(webhook) },
    };
  }
  await source.initialize();
  try {
    const counts = await redact(source, expected);
    console.log(
      JSON.stringify({ mode: expected ? 'applied' : 'preview', ...counts }),
    );
  } finally {
    await source.destroy();
  }
}

void main(process.argv.slice(2)).catch((error) => {
  console.error(
    error instanceof Error && !('query' in error)
      ? error.message
      : 'Redaction could not finish. Verify the target and preview again.',
  );
  process.exitCode = 1;
});
