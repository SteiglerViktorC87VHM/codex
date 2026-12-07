import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Optional,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { defer, firstValueFrom } from 'rxjs';
import { catalogRedisEnabled } from '../config/runtime-config';
import { CatalogCache } from './catalog-cache';

const catalogScope =
  /^\/(?:page\/store|component\/page)\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

@Injectable()
export class CatalogCacheInterceptor implements NestInterceptor {
  constructor(@Optional() private readonly cache?: CatalogCache) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const cache = this.cache;
    if (!cache || !catalogRedisEnabled()) return next.handle();
    const http = context.switchToHttp();
    const { method, path } = http.getRequest<Request>();
    const scope = path.toLowerCase();
    if (method !== 'GET' || !catalogScope.test(scope)) return next.handle();

    const response = http.getResponse<Response>();
    response.setHeader('X-Cache', 'MISS');
    return defer(() =>
      cache.read(
        scope,
        () => firstValueFrom(next.handle()),
        () => response.setHeader('X-Cache', 'HIT'),
      ),
    );
  }
}
