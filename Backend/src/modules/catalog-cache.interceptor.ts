import { CacheInterceptor } from '@nestjs/cache-manager';
import { ExecutionContext, Injectable } from '@nestjs/common';

const catalogPath = /^\/(?:product\/store|page\/store|component\/page)\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

@Injectable()
export class CatalogCacheInterceptor extends CacheInterceptor {
  protected async trackBy(context: ExecutionContext): Promise<string | undefined> {
    const url = await super.trackBy(context);
    // These handlers use only the route ID. Match the keys their writers delete.
    const path = url?.split('?', 1)[0];
    return path && catalogPath.test(path) ? path : undefined;
  }
}
