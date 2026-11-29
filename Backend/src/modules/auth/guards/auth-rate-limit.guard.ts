import {
  CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable,
  OnModuleDestroy, ServiceUnavailableException,
} from '@nestjs/common';
import { createClient } from '@keyv/redis';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';

@Injectable()
export class AuthRateLimitGuard implements CanActivate, OnModuleDestroy {
  private readonly redis = createClient({
    socket: {
      host: process.env.REDIS_HOST ?? 'localhost',
      port: Number(process.env.REDIS_PORT ?? 6379),
      connectTimeout: 1500,
      reconnectStrategy: false,
    },
  }).on('error', () => undefined);
  private connecting?: Promise<unknown>;

  async canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const address = createHash('sha256').update(request.ip ?? request.socket.remoteAddress ?? 'unknown').digest('hex');
    const isLogin = context.getHandler().name === 'login';
    const window = isLogin ? 60 : 900;
    const limit = isLogin ? 30 : 12;
    const key = `auth:limit:${context.getHandler().name}:${address}`;
    let count: number;
    try {
      if (this.connecting) await this.connecting;
      else if (!this.redis.isReady) {
        this.connecting = this.redis.connect().finally(() => { this.connecting = undefined; });
        await this.connecting;
      }
      count = Number(await this.redis.eval(
        "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; return n",
        { keys: [key], arguments: [String(window)] },
      ));
    } catch {
      throw new ServiceUnavailableException('A hitelesítés átmenetileg nem érhető el.');
    }
    if (count > limit) {
      http.getResponse<Response>().setHeader('Retry-After', window);
      throw new HttpException('Túl sok próbálkozás. Próbáld újra később.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  onModuleDestroy() {
    if (this.redis.isOpen) this.redis.destroy();
  }
}
