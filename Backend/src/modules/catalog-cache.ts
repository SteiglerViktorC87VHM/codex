import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { createClient } from '@keyv/redis';
import { DataSource } from 'typeorm';
import { redisConnection } from '../config/runtime-config';

const redisDeadlineMs = 180;
const leaseMs = 5000;
const releaseLease = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
  return 0`;
const publishAndRelease = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    redis.call('SET', KEYS[2], ARGV[2], 'EX', 60)
    redis.call('DEL', KEYS[1])
    return 1
  end
  return 0`;

type Ticket = { value: string } | { key: string; lease: string; owner: string };

@Injectable()
export class CatalogCache implements OnModuleDestroy {
  private readonly client = createClient(redisConnection()).on('error', () => undefined);
  private connecting?: Promise<unknown>;
  private retryAfter = 0;
  private stopped = false;

  constructor(private readonly database: DataSource) {}

  async invalidateAll(): Promise<void> {
    await this.database.query("UPDATE public.catalog_cache_revisions SET revision = gen_random_uuid() WHERE scope = 'epoch'");
  }

  async read(scope: string, load: () => Promise<unknown>, markHit: () => void): Promise<unknown> {
    if (Date.now() < this.retryAfter) return load();

    let stamp: { epoch: string; revision: string; productEpoch: string | null } | undefined;
    try {
      [stamp] = await this.database.query(
        `SELECT epoch.revision AS epoch, resource.revision, category.revision AS "productEpoch"
         FROM public.catalog_cache_revisions AS epoch
         JOIN public.catalog_cache_revisions AS resource ON resource.scope = $1
         LEFT JOIN public.catalog_cache_revisions AS category
           ON category.scope = 'product-epoch' AND split_part($1, '/', 2) = 'product'
         WHERE epoch.scope = 'epoch'`,
        [scope],
      );
    } catch {
      return load();
    }
    // A miss for an unknown identifier must not allocate a Redis key.
    if (!stamp || (scope.startsWith('/product/') && !stamp.productEpoch)) return load();

    const key = `catalog:v2:{${stamp.epoch}:${stamp.productEpoch ?? '-'}:${scope}:${stamp.revision}}`;
    const ticket = await this.redis(signal => this.acquire(key, signal));
    if (!ticket) return load();
    if ('value' in ticket) {
      try {
        const value: unknown = JSON.parse(ticket.value);
        if (Array.isArray(value)) {
          markHit();
          return value;
        }
      } catch {
        // A malformed cache record should have no effect on the database response.
      }
      return load();
    }

    try {
      const value = await load();
      if (Array.isArray(value)) {
        const encoded = JSON.stringify(value);
        if (Buffer.byteLength(encoded) <= 1_048_576) {
          await this.redis(() => this.client.eval(publishAndRelease, {
            keys: [ticket.lease, ticket.key],
            arguments: [ticket.owner, encoded],
          }));
          return value;
        }
      }
      await this.release(ticket);
      return value;
    } catch (error) {
      await this.release(ticket);
      throw error;
    }
  }

  private async acquire(key: string, signal: AbortSignal): Promise<Ticket | undefined> {
    const lease = key + ':lease';
    const owner = randomUUID();
    for (let attempt = 0; attempt < 5; attempt++) {
      signal.throwIfAborted();
      const value = await this.client.get(key);
      if (value !== null) return { value };
      if (await this.client.set(lease, owner, { NX: true, PX: leaseMs })) {
        // Another loader may have published between GET and SET NX.
        const settled = await this.client.get(key);
        if (settled === null) return { key, lease, owner };
        await this.client.eval(releaseLease, { keys: [lease], arguments: [owner] });
        return { value: settled };
      }
      if (attempt < 4) await delay(20, undefined, { signal });
    }
    return undefined;
  }

  private release(ticket: Exclude<Ticket, { value: string }>) {
    return this.redis(() => this.client.eval(releaseLease, { keys: [ticket.lease], arguments: [ticket.owner] }));
  }

  private async redis<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
    if (this.stopped || Date.now() < this.retryAfter) return undefined;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const command = async () => {
        if (!this.client.isReady) {
          this.connecting ??= this.client.connect().finally(() => { this.connecting = undefined; });
          await this.connecting;
        }
        abort.signal.throwIfAborted();
        return operation(abort.signal);
      };
      return await Promise.race([command(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Catalog Redis deadline')), redisDeadlineMs);
      })]);
    } catch {
      abort.abort();
      if (this.client.isOpen) this.client.destroy();
      this.retryAfter = Date.now() + 750;
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.client.isOpen) this.client.destroy();
  }
}

@Global()
@Module({ providers: [CatalogCache], exports: [CatalogCache] })
export class CatalogCacheModule {}
