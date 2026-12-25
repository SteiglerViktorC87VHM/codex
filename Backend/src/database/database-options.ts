import { ShippingAttempts1764100000014 } from './migrations/1764100000014-shipping-attempts';
import { environmentUrl, positivePort } from '../config/runtime-config';
import { DataSourceOptions } from 'typeorm';
import { InitialSchema1764100000000 } from './migrations/1764100000000-initial-schema';
import { PasswordReset1764100000001 } from './migrations/1764100000001-password-reset';

import { StoreAnalyticsIndexes1764100000002 } from './migrations/1764100000002-store-analytics-indexes';
import { NotificationAndWebhookIndexes1764100000003 } from './migrations/1764100000003-notification-and-webhook-indexes';

import { CatalogCacheRevisions1764100000004 } from './migrations/1764100000004-catalog-cache-revisions';

import { RevokedAccessTokens1764100000005 } from './migrations/1764100000005-revoked-access-tokens';
import { BuilderRevisions1764100000006 } from './migrations/1764100000006-builder-revisions';
import { ProductOptionsIndex1764100000007 } from './migrations/1764100000007-product-options-index';

import { CustomerProfileFullName1764100000008 } from './migrations/1764100000008-customer-profile-full-name';

import { ExternalIdentities1764100000009 } from './migrations/1764100000009-external-identities';

import { OAuthAccountProtection1764100000010 } from './migrations/1764100000010-oauth-account-protection';
import { AnalyticsUtc1764100000011 } from './migrations/1764100000011-analytics-utc';
import { AuditRecovery1764100000012 } from './migrations/1764100000012-audit-recovery';
import { PaymentBinding1764100000013 } from './migrations/1764100000013-payment-binding';

export const databaseMigrations = [
  InitialSchema1764100000000,
  PasswordReset1764100000001,
  StoreAnalyticsIndexes1764100000002,
  NotificationAndWebhookIndexes1764100000003,
  CatalogCacheRevisions1764100000004,
  RevokedAccessTokens1764100000005,
  BuilderRevisions1764100000006,
  ProductOptionsIndex1764100000007,
  CustomerProfileFullName1764100000008,
  ExternalIdentities1764100000009,
  OAuthAccountProtection1764100000010,
  AnalyticsUtc1764100000011,
  AuditRecovery1764100000012,
  PaymentBinding1764100000013,
  ShippingAttempts1764100000014,
];

export function databaseOptions(
  get: (key: string) => string | undefined,
  migration = false,
): DataSourceOptions {
  const production = get('NODE_ENV') === 'production';
  const rawUrl =
    (migration ? get('DATABASE_MIGRATION_URL') : undefined) ||
    get('DATABASE_URL');
  const url = rawUrl
    ? environmentUrl(rawUrl, 'DATABASE_URL', ['postgres:', 'postgresql:'])
    : undefined;
  const mode =
    get('DATABASE_SSL_MODE') ??
    url?.searchParams.get('sslmode') ??
    (production ? 'verify-full' : 'disable');
  if (
    !['disable', 'require', 'verify-ca', 'verify-full'].includes(mode) ||
    (production && mode === 'disable')
  ) {
    throw new Error('DATABASE_SSL_MODE must enable verified TLS in production');
  }
  const ca = get('DATABASE_SSL_CA');
  if (url) {
    if (url.port) positivePort(url.port, 'DATABASE_URL port', 5432);
    if (!url.pathname || url.pathname === '/' || url.hash)
      throw new Error('DATABASE_URL must name the database');
    // pg-connection-string can replace the supplied SSL object when these are in the URL.
    for (const parameter of [
      'sslmode',
      'ssl',
      'sslcert',
      'sslkey',
      'sslrootcert',
    ])
      url.searchParams.delete(parameter);
  }
  const required = (name: string) => {
    const value = get(name);
    if (!value)
      throw new Error(`${name} is required when DATABASE_URL is absent`);
    return value;
  };
  return {
    type: 'postgres',
    installExtensions: false,
    ...(url
      ? { url: url.href }
      : {
          host: required('DATABASE_HOST'),
          port: positivePort(get('DATABASE_PORT'), 'DATABASE_PORT', 5432),
          username: required('DATABASE_USER'),
          password: required('DATABASE_PASS'),
          database: required('DATABASE_NAME'),
        }),
    migrations: databaseMigrations,
    ssl:
      mode === 'disable'
        ? false
        : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    connectTimeoutMS: 5000,
  };
}
