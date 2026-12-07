import { DataSource } from 'typeorm';
import source from './migration-data-source';
import { withMigrationLock } from './migration-lock';
import { InitialSchema1764100000000 } from './migrations/1764100000000-initial-schema';
import { passwordResetQueries } from './migrations/1764100000001-password-reset';

import { analyticsIndexes } from './migrations/1764100000002-store-analytics-indexes';
import { notificationAndWebhookIndexes } from './migrations/1764100000003-notification-and-webhook-indexes';

import { revokedAccessTokenQueries } from './migrations/1764100000005-revoked-access-tokens';

async function adoptBaseline() {
  const baseline = new DataSource({
    ...source.options,
    migrations: [InitialSchema1764100000000],
  });
  return withMigrationLock(baseline, async (executor) => {
    if (!(await executor.showMigrations())) {
      console.log('The initial migration is already recorded.');
      return;
    }

    const pending = (
      await baseline.driver.createSchemaBuilder().log()
    ).upQueries
      .map(({ query }) => query.trim())
      .sort();
    const expected = [
      ...passwordResetQueries,
      ...analyticsIndexes,
      ...notificationAndWebhookIndexes,
      ...revokedAccessTokenQueries,
    ].sort();
    if (
      pending.length !== expected.length ||
      pending.some((query, index) => query !== expected[index])
    ) {
      throw new Error(
        'The database differs from the supported baseline. Review the schema before adopting it.',
      );
    }

    executor.fake = true;
    await executor.executePendingMigrations();
    console.log(
      'The verified baseline was recorded. Run npm run db:migrate to apply pending migrations.',
    );
  });
}

adoptBaseline().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
