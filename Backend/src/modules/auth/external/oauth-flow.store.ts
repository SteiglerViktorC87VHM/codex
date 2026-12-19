import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createClient } from '@keyv/redis';
import {
  redisConnection,
  withRedisCommandDeadline,
} from '../../../config/runtime-config';

interface BrowserFlow {
  binding: string;
}

@Injectable()
export class OAuthFlowStore implements OnModuleDestroy {
  private readonly redis = createClient(redisConnection()).on(
    'error',
    () => undefined,
  );
  private connecting?: Promise<unknown>;

  private async command<T>(execute: () => Promise<T>): Promise<T> {
    try {
      return await withRedisCommandDeadline(
        (async () => {
          if (this.connecting) await this.connecting;
          else if (!this.redis.isReady) {
            this.connecting = this.redis.connect().finally(() => {
              this.connecting = undefined;
            });
            await this.connecting;
          }
          return execute();
        })(),
      );
    } catch {
      if (this.redis.isOpen) this.redis.destroy();
      throw new ServiceUnavailableException(
        'A külső hitelesítés átmenetileg nem érhető el.',
      );
    }
  }

  async put(key: string, value: BrowserFlow) {
    await this.command(() =>
      this.redis.set(`auth:oauth:${key}`, JSON.stringify(value), {
        expiration: { type: 'EX', value: 600 },
      }),
    );
  }

  async take<T extends BrowserFlow>(
    key: string,
    binding: string,
  ): Promise<T | undefined> {
    const value = await this.command(() =>
      this.redis.eval(
        `local raw = redis.call('GET', KEYS[1])
       if not raw or cjson.decode(raw).binding ~= ARGV[1] then return false end
       redis.call('DEL', KEYS[1]); return raw`,
        { keys: [`auth:oauth:${key}`], arguments: [binding] },
      ),
    );
    return typeof value === 'string' ? (JSON.parse(value) as T) : undefined;
  }

  onModuleDestroy() {
    if (this.redis.isOpen) this.redis.destroy();
  }
}
