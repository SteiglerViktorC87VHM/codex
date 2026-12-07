import source from './migration-data-source';
import { withMigrationLock } from './migration-lock';

void withMigrationLock(source, async (executor, runner) => {
  await runner.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
  return executor.executePendingMigrations();
})
  .then((migrations) => {
    console.log(
      migrations.length
        ? `Applied ${migrations.length} migration(s).`
        : 'No pending migrations.',
    );
  })
  .catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
