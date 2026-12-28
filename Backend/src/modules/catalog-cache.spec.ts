import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { CatalogCache } from './catalog-cache';

const mockRedis = {
  get: jest.fn(),
  set: jest.fn(),
  isReady: true,
  isOpen: false,
  destroy: jest.fn(),
  on: jest.fn().mockReturnThis(),
};

jest.mock('@keyv/redis', () => ({ createClient: () => mockRedis }));

describe('optional local catalog cache', () => {
  const scope = '/component/page/a0000000-0000-4000-8000-000000000001';
  const stamp = { epoch: 'epoch', revision: 'original' };
  const load = jest.fn(async () => ['database']);
  const markHit = jest.fn();
  const query = jest.fn();
  let cache: CatalogCache;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(process, 'env', {
      ...process.env,
      CATALOG_LOCAL_CACHE_ENABLED: 'true',
    });
    query.mockResolvedValue([stamp]);
    mockRedis.get.mockResolvedValue('["cached"]');
    cache = new CatalogCache({ query } as unknown as DataSource);
  });

  afterEach(() => {
    cache.onModuleDestroy();
    jest.restoreAllMocks();
  });

  it('rechecks publication after the fifth failed lease attempt without stealing it', async () => {
    mockRedis.set.mockResolvedValue(null);
    mockRedis.get.mockReset().mockResolvedValue('["published"]');
    for (let i = 0; i < 5; i++) mockRedis.get.mockResolvedValueOnce(null);
    expect(await cache.read(scope, load, markHit)).toEqual(['published']);
    expect(mockRedis.set).toHaveBeenCalledTimes(5);
    expect(load).not.toHaveBeenCalled();
    expect(markHit).toHaveBeenCalledTimes(1);
  });

  it('only skips Redis when PostgreSQL confirms the same revision', async () => {
    expect(await cache.read(scope, load, markHit)).toEqual(['cached']);
    expect(await cache.read(scope, load, markHit)).toEqual(['cached']);
    expect(query).toHaveBeenCalledTimes(2);
    expect(mockRedis.get).toHaveBeenCalledTimes(1);

    query.mockResolvedValue([{ ...stamp, revision: 'next' }]);
    mockRedis.get.mockResolvedValue('["fresh"]');
    expect(await cache.read(scope, load, markHit)).toEqual(['fresh']);
    expect(mockRedis.get).toHaveBeenCalledTimes(2);

    query.mockRejectedValue(new Error('version lookup failed'));
    expect(await cache.read(scope, load, markHit)).toEqual(['database']);
    expect(markHit).toHaveBeenCalledTimes(3);
  });

  it('does not contact Redis for a scope without a database revision', async () => {
    query.mockResolvedValue([]);
    expect(await cache.read(scope, load, markHit)).toEqual(['database']);
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(markHit).not.toHaveBeenCalled();
  });

  it.each(['invalid JSON', '{"not":"an array"}'])(
    'uses the database for a malformed payload %s',
    async (value) => {
      mockRedis.get.mockResolvedValue(value);
      expect(await cache.read(scope, load, markHit)).toEqual(['database']);
      expect(markHit).not.toHaveBeenCalled();
      mockRedis.get.mockResolvedValue('["recovered"]');
      expect(await cache.read(scope, load, markHit)).toEqual(['recovered']);
    },
  );

  it('returns fresh reads during a Redis deadline and retries after the backoff', async () => {
    jest.useFakeTimers({ now: 10_000 });
    try {
      mockRedis.get.mockReturnValueOnce(new Promise<never>(() => undefined));
      const first = cache.read(scope, load, markHit);
      await jest.advanceTimersByTimeAsync(180);
      expect(await first).toEqual(['database']);
      expect(await cache.read(scope, load, markHit)).toEqual(['database']);
      expect(mockRedis.get).toHaveBeenCalledTimes(1);
      expect(markHit).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(750);
      mockRedis.get.mockResolvedValue('["recovered"]');
      expect(await cache.read(scope, load, markHit)).toEqual(['recovered']);
      expect(query).toHaveBeenCalledTimes(2);
      expect(markHit).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('discards an open Redis connection after a failed read and serves the authoritative value', async () => {
    jest.replaceProperty(mockRedis, 'isOpen', true);
    mockRedis.destroy.mockImplementationOnce(() => {
      mockRedis.isOpen = false;
    });
    mockRedis.get.mockRejectedValueOnce(
      new Error('synthetic Redis disconnect'),
    );

    expect(await cache.read(scope, load, markHit)).toEqual(['database']);
    expect(mockRedis.destroy).toHaveBeenCalledTimes(1);
    expect(markHit).not.toHaveBeenCalled();
  });

  it('leaves a closed Redis client alone and cancels the completed command deadline', async () => {
    jest.useFakeTimers();
    try {
      mockRedis.get.mockRejectedValueOnce(new Error('synthetic Redis failure'));
      expect(await cache.read(scope, load, markHit)).toEqual(['database']);
      expect(mockRedis.destroy).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('expires entries without renewing them on hits', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    await cache.read(scope, load, markHit);
    now.mockReturnValue(12_999);
    await cache.read(scope, load, markHit);
    expect(mockRedis.get).toHaveBeenCalledTimes(1);
    now.mockReturnValue(13_000);
    await cache.read(scope, load, markHit);
    expect(mockRedis.get).toHaveBeenCalledTimes(2);
  });

  it('evicts the oldest entry when the local entry budget is exhausted', async () => {
    for (let index = 0; index <= 128; index++) {
      await cache.read(`${scope}-${index}`, load, markHit);
    }
    expect(mockRedis.get).toHaveBeenCalledTimes(129);
    await cache.read(`${scope}-128`, load, markHit);
    expect(mockRedis.get).toHaveBeenCalledTimes(129);
    await cache.read(`${scope}-0`, load, markHit);
    expect(mockRedis.get).toHaveBeenCalledTimes(130);
  });

  it('reports aggregate metrics without including resource identities or values', async () => {
    jest.useFakeTimers();
    jest.replaceProperty(process, 'env', {
      ...process.env,
      CATALOG_CACHE_METRICS: 'true',
    });
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const monitored = new CatalogCache({ query } as unknown as DataSource);
    try {
      await monitored.read(scope, load, markHit);
      await monitored.read(scope, load, markHit);
      mockRedis.get.mockRejectedValueOnce(new Error('synthetic metric probe'));
      await monitored.read(scope + '-uncached', load, markHit);
      jest.advanceTimersByTime(60_000);
      expect(log).toHaveBeenCalledTimes(1);
      const output = log.mock.calls[0][0];
      expect(JSON.parse(output)).toMatchObject({
        component: { localHits: 1, redisHits: 1, misses: 0, fallbacks: 1 },
        redisErrors: 1,
        localEntries: 1,
      });
      expect(output).not.toContain(scope);
      expect(output).not.toContain('cached');
    } finally {
      monitored.onModuleDestroy();
      jest.useRealTimers();
    }
  });
});
