import source from './migration-data-source';
import { withMigrationLock } from './migration-lock';

void withMigrationLock(source, async (executor) => {
  if (await executor.showMigrations())
    throw new Error('Database has pending migrations.');
  const diff = await source.driver.createSchemaBuilder().log();
  if (diff.upQueries.length)
    throw new Error(
      `Schema differs from entity metadata (${diff.upQueries.length} changes).`,
    );
  console.log('Migration history and schema match.');
}).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
