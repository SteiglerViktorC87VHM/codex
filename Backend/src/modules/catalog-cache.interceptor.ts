import { catalogRedisEnabled } from '../config/runtime-config';
import { CacheInterceptor } from '@nestjs/cache-manager';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  StreamableFile,
} from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { of, tap } from 'rxjs';

const catalogPath =
  /^\/(?:product\/store|page\/store|component\/page)\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const readTimeoutMs = 200;
const timedOut = Symbol('catalog cache read timeout');

@Injectable()
export class CatalogCacheInterceptor extends CacheInterceptor {
  declare protected readonly cacheManager: Cache;
  private readonly logger = new Logger(CatalogCacheInterceptor.name);
  private stalledRead?: Promise<unknown>;

  protected async trackBy(
    context: ExecutionContext,
  ): Promise<string | undefined> {
    const url = await super.trackBy(context);
    // These handlers use only the route ID. Match the keys their writers delete.
    const path = url?.split('?', 1)[0];
    return path && catalogPath.test(path) ? path : undefined;
  }

  async intercept(context: ExecutionContext, next: CallHandler) {
    if (!catalogRedisEnabled()) return next.handle();
    const key = await this.trackBy(context);
    if (!key || this.stalledRead) return next.handle();

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const read = this.cacheManager.get(key);
      const deadline = new Promise<typeof timedOut>((resolve) => {
        timer = setTimeout(() => resolve(timedOut), readTimeoutMs);
      });
      const value = await Promise.race([read, deadline]);
      if (value === timedOut) {
        // Let the adapter reconnect in the background without adding work to its offline queue.
        // Requests that bypass Redis never fill a cache entry later.
        this.stalledRead = read;
        const resume = () => {
          if (this.stalledRead === read) this.stalledRead = undefined;
        };
        void read.then(resume, resume);
        return next.handle();
      }

      this.setHeadersWhenHttp(context, value);
      if (value != null) return of(value);

      return next.handle().pipe(
        tap((response: unknown) => {
          if (response instanceof StreamableFile) return;
          void this.cacheManager.set(key, response).catch(() => {
            this.logger.warn('Could not fill a catalog cache entry.');
          });
        }),
      );
    } catch {
      return next.handle();
    } finally {
      clearTimeout(timer);
    }
  }
}
