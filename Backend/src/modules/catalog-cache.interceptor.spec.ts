import type { ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { CatalogCacheInterceptor } from './catalog-cache.interceptor';
import type { CatalogCache } from './catalog-cache';

const scope = '/component/page/a0000000-0000-4000-8000-000000000001';
const context = (path = scope) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ method: 'GET', path }),
      getResponse: () => ({ setHeader: jest.fn() }),
    }),
  }) as unknown as ExecutionContext;

it('uses only catalog UUID scopes and invokes the original handler through the cache', async () => {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    CATALOG_CACHE_ENABLED: 'true',
  });
  try {
    const cache = {
      read: jest.fn(async (_scope, load: () => Promise<unknown>) => load()),
    };
    const interceptor = new CatalogCacheInterceptor(
      cache as unknown as CatalogCache,
    );
    const next = { handle: jest.fn(() => of(['database'])) };
    expect(await lastValueFrom(interceptor.intercept(context(), next))).toEqual(
      ['database'],
    );
    expect(cache.read).toHaveBeenCalledWith(
      scope,
      expect.any(Function),
      expect.any(Function),
    );
    const unrelated = await interceptor.intercept(context('/audit-logs'), next);
    expect(await lastValueFrom(unrelated)).toEqual(['database']);
    const stockList = await interceptor.intercept(
      context(scope.replace('component/page', 'product/store')),
      next,
    );
    expect(await lastValueFrom(stockList)).toEqual(['database']);
    expect(cache.read).toHaveBeenCalledTimes(1);
  } finally {
    env.restore();
  }
});

it('reads from PostgreSQL without consulting Redis by default in production', async () => {
  const env = jest.replaceProperty(process, 'env', { NODE_ENV: 'production' });
  try {
    const cache = { read: jest.fn() };
    const interceptor = new CatalogCacheInterceptor(
      cache as unknown as CatalogCache,
    );
    const result = await interceptor.intercept(context(), {
      handle: () => of(['database']),
    });
    expect(await lastValueFrom(result)).toEqual(['database']);
    expect(cache.read).not.toHaveBeenCalled();
  } finally {
    env.restore();
  }
});
