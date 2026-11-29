import { DataSourceOptions } from 'typeorm';
import { InitialSchema1764100000000 } from './migrations/1764100000000-initial-schema';
import { PasswordReset1764100000001 } from './migrations/1764100000001-password-reset';

import { StoreAnalyticsIndexes1764100000002 } from './migrations/1764100000002-store-analytics-indexes';
import { NotificationAndWebhookIndexes1764100000003 } from './migrations/1764100000003-notification-and-webhook-indexes';

export const databaseMigrations = [
  InitialSchema1764100000000,
  PasswordReset1764100000001,
  StoreAnalyticsIndexes1764100000002,
  NotificationAndWebhookIndexes1764100000003,
];

export function databaseOptions(get: (key: string) => string): DataSourceOptions {
  return {
    type: 'postgres',
    host: get('DATABASE_HOST'),
    port: Number(get('DATABASE_PORT')),
    username: get('DATABASE_USER'),
    password: get('DATABASE_PASS'),
    database: get('DATABASE_NAME'),
    migrations: databaseMigrations,
    ssl: false,
  };
}
