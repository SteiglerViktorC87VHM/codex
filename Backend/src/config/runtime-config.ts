import type { RedisClientOptions } from '@keyv/redis';

export function positivePort(
  value: string | undefined,
  setting: string,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  const port = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(`${setting} must be a TCP port between 1 and 65535`);
  }
  return port;
}

export function environmentUrl(
  value: string,
  setting: string,
  protocols: string[],
): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${setting} must be a valid URL`);
  }
  if (!protocols.includes(url.protocol) || !url.hostname) {
    throw new Error(`${setting} uses an unsupported protocol or missing host`);
  }
  return url;
}

function publicOrigin(
  value: string | undefined,
  setting: string,
  production: boolean,
): string {
  if (!value) throw new Error(`${setting} is required`);
  const url = environmentUrl(
    value,
    setting,
    production ? ['https:'] : ['http:', 'https:'],
  );
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${setting} must contain only an origin`);
  }
  return url.origin;
}

export function redisConnection(
  env: NodeJS.ProcessEnv = process.env,
): RedisClientOptions {
  const socket = { connectTimeout: 1000, reconnectStrategy: false as const };
  if (env.REDIS_URL) {
    const url = environmentUrl(
      env.REDIS_URL,
      'REDIS_URL',
      env.NODE_ENV === 'production' ? ['rediss:'] : ['redis:', 'rediss:'],
    );
    if (url.port) positivePort(url.port, 'REDIS_URL port', 6379);
    if (url.hash) throw new Error('REDIS_URL must not contain a fragment');
    return { url: url.href, socket, disableOfflineQueue: true };
  }
  if (env.NODE_ENV === 'production')
    throw new Error('A rediss: REDIS_URL is required in production');
  return {
    socket: {
      ...socket,
      host: env.REDIS_HOST || 'localhost',
      port: positivePort(env.REDIS_PORT, 'REDIS_PORT', 6379),
    },
    disableOfflineQueue: true,
  };
}

export function catalogRedisEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.CATALOG_CACHE_ENABLED === undefined
    ? env.NODE_ENV !== 'production'
    : env.CATALOG_CACHE_ENABLED === 'true';
}

export function validateRuntimeEnvironment(
  env: NodeJS.ProcessEnv = process.env,
) {
  const production = env.NODE_ENV === 'production';
  const port = positivePort(env.PORT, 'PORT', 3000);
  const trustedProxyHops = Number(env.TRUST_PROXY_HOPS ?? '0');
  if (
    (env.TRUST_PROXY_HOPS !== undefined &&
      !/^\d+$/.test(env.TRUST_PROXY_HOPS)) ||
    !Number.isSafeInteger(trustedProxyHops) ||
    trustedProxyHops < 0
  ) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
  }
  const frontendOrigin = publicOrigin(
    env.FRONTEND_URL ?? (production ? undefined : 'http://localhost:3001'),
    'FRONTEND_URL',
    production,
  );
  if (production || env.BACKEND_URL !== undefined)
    publicOrigin(env.BACKEND_URL, 'BACKEND_URL', production);
  redisConnection(env);
  for (const name of [
    'CATALOG_CACHE_ENABLED',
    'SMTP_SECURE',
    'SWAGGER_ENABLED',
    'DATABASE_SYNCHRONIZE',
    'REQUEST_LOG',
  ] as const) {
    const value = env[name];
    if (value !== undefined && value !== 'true' && value !== 'false')
      throw new Error(`${name} must be true or false`);
  }
  const key = env.STRIPE_SECRET_KEY;
  if (!key || !/^([sr]k)_(test|live)_\S+$/.test(key))
    throw new Error('STRIPE_SECRET_KEY must be a Stripe server key');
  positivePort(env.SMTP_PORT, 'SMTP_PORT', 1025);
  if (!!env.SMTP_USER !== !!env.SMTP_PASS)
    throw new Error('SMTP_USER and SMTP_PASS must be provided together');
  if (production) {
    for (const name of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM'] as const) {
      if (!env[name]?.trim())
        throw new Error(`${name} is required in production`);
    }
    if (!/^whsec_\S+$/.test(env.STRIPE_WEBHOOK_SECRET ?? '')) {
      throw new Error('STRIPE_WEBHOOK_SECRET must be configured in production');
    }
    if (env.DATABASE_SYNCHRONIZE === 'true')
      throw new Error('DATABASE_SYNCHRONIZE is not allowed in production');
  }
  return { port, trustedProxyHops, frontendOrigin };
}

export async function withRedisCommandDeadline<T>(
  command: Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      command,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Redis command timed out')),
          1000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
