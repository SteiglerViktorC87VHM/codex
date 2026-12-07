import { DataSource, MigrationExecutor, QueryRunner } from 'typeorm';

// Stable application-specific key for all releases sharing the same database.
const migrationLockKey = 1764100000;

export async function withMigrationLock<T>(
  source: DataSource,
  execute: (executor: MigrationExecutor, runner: QueryRunner) => Promise<T>,
): Promise<T> {
  await source.initialize();
  try {
    const runner = source.createQueryRunner();
    try {
      await runner.startTransaction();
      const rows: { locked: boolean }[] = await runner.query(
        'SELECT pg_try_advisory_xact_lock($1) AS locked',
        [migrationLockKey],
      );
      if (!rows[0]?.locked)
        throw new Error(
          'Another migration process is active. Retry after it finishes.',
        );
      const executor = new MigrationExecutor(source, runner);
      executor.transaction = 'all';
      const result = await execute(executor, runner);
      await runner.commitTransaction();
      return result;
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  } finally {
    await source.destroy();
  }
}
