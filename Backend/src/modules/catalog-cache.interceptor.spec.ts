import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { CatalogCacheInterceptor } from './catalog-cache.interceptor';

class TestCatalogCache extends CatalogCacheInterceptor {
  protected trackBy() {
    return Promise.resolve('/component/page/fixture');
  }
}

it('bypasses a stalled Redis read, skips filling it and resumes after recovery', async () => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, CATALOG_CACHE_ENABLED: 'true' });
  jest.useFakeTimers();
  try {
    let recover!: (value: unknown) => void;
    const slowRead = new Promise((resolve) => {
      recover = resolve;
    });
    const cache = {
      get: jest.fn().mockReturnValueOnce(slowRead).mockResolvedValue(['cache']),
      set: jest.fn(),
    };
    const interceptor = new TestCatalogCache(cache, new Reflector());
    const context = {} as ExecutionContext;
    const handle = jest.fn(() => of(['database']));

    const first = interceptor.intercept(context, { handle });
    await jest.advanceTimersByTimeAsync(200);
    expect(await lastValueFrom(await first)).toEqual(['database']);
    expect(
      await lastValueFrom(await interceptor.intercept(context, { handle })),
    ).toEqual(['database']);
    expect(cache.get).toHaveBeenCalledTimes(1);
    recover(['late']);
    await slowRead;
    expect(
      await lastValueFrom(await interceptor.intercept(context, { handle })),
    ).toEqual(['cache']);
    expect(cache.set).not.toHaveBeenCalled();
    expect(handle).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
    env.restore();
  }
});

it('reads from PostgreSQL without consulting Redis by default in production', async () => {
  const env = jest.replaceProperty(process, 'env', { NODE_ENV: 'production' });
  try {
    const cache = { get: jest.fn(), set: jest.fn() };
    const interceptor = new TestCatalogCache(cache, new Reflector());
    const result = await interceptor.intercept({} as ExecutionContext, { handle: () => of(['database']) });
    expect(await lastValueFrom(result)).toEqual(['database']);
    expect(cache.get).not.toHaveBeenCalled();
    expect(cache.set).not.toHaveBeenCalled();
  } finally {
    env.restore();
  }
});
