import {
  Controller,
  Get,
  Header,
  Injectable,
  Module,
  OnModuleDestroy,
  Res,
} from '@nestjs/common';
import { createClient } from '@keyv/redis';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import {
  redisConnection,
  withRedisCommandDeadline,
} from '../../config/runtime-config';

async function bounded(probe: Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      probe,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 1200);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class Readiness implements OnModuleDestroy {
  private readonly redis = createClient(redisConnection()).on(
    'error',
    () => undefined,
  );
  private postgresProbe?: Promise<boolean>;
  private redisProbe?: Promise<boolean>;

  constructor(private readonly database: DataSource) {}

  async check() {
    // Keep sharing the deadline result until the original query releases its
    // connection. Repeated polls must not attach reactions to a stalled query.
    this.postgresProbe ??= bounded(
      this.database
        .query('SELECT 1')
        .then(
          () => true,
          () => false,
        )
        .finally(() => {
          this.postgresProbe = undefined;
        }),
    );
    this.redisProbe ??= this.pingRedis().finally(() => {
      this.redisProbe = undefined;
    });
    const [postgres, redis] = await Promise.all([
      this.postgresProbe,
      this.redisProbe,
    ]);
    return {
      status: postgres && redis ? 'ready' : 'unavailable',
      checks: {
        postgres: postgres ? 'up' : 'down',
        redis: redis ? 'up' : 'down',
      },
    };
  }

  private async pingRedis() {
    try {
      return (
        (await withRedisCommandDeadline(
          (async () => {
            if (!this.redis.isReady) await this.redis.connect();
            return this.redis.ping();
          })(),
        )) === 'PONG'
      );
    } catch {
      if (this.redis.isOpen) this.redis.destroy();
      return false;
    }
  }

  onModuleDestroy() {
    if (this.redis.isOpen) this.redis.destroy();
  }
}

@Controller('health')
class HealthController {
  constructor(private readonly readiness: Readiness) {}

  @Get('live')
  @Header('Cache-Control', 'no-store')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready(@Res({ passthrough: true }) response: Response) {
    const result = await this.readiness.check();
    response.status(result.status === 'ready' ? 200 : 503);
    return result;
  }
}

@Module({ controllers: [HealthController], providers: [Readiness] })
export class HealthModule {}
