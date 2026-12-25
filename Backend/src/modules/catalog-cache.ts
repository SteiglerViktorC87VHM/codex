import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Global,
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
} from '@nestjs/common';
import { createClient } from '@keyv/redis';
import { DataSource } from 'typeorm';
import { redisConnection } from '../config/runtime-config';

const redisDeadlineMs = 180;
const leaseMs = 5000;
const maxValueBytes = 1_048_576;
const localTtlMs = 3000;
const localMaxBytes = 8 * maxValueBytes;
const localMaxEntries = 128;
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
type LocalEntry = { value: string; bytes: number; expiresAt: number };

function catalogCounters() {
  return {
    localHits: 0,
    redisHits: 0,
    misses: 0,
    fallbacks: 0,
    fills: 0,
    fillMs: 0,
  };
}

@Injectable()
export class CatalogCache implements OnModuleDestroy {
  private readonly client = createClient(redisConnection()).on(
    'error',
    () => undefined,
  );
  private connecting?: Promise<unknown>;
  private retryAfter = 0;
  private stopped = false;
  private readonly localEnabled =
    process.env.CATALOG_LOCAL_CACHE_ENABLED === 'true';
  private readonly localEntries = new Map<string, LocalEntry>();
  private localBytes = 0;
  private readonly diagnostics =
    process.env.CATALOG_CACHE_METRICS === 'true'
      ? {
          page: catalogCounters(),
          component: catalogCounters(),
          redisErrors: 0,
          manualInvalidations: 0,
        }
      : undefined;
  private readonly diagnosticsTimer = this.diagnostics
    ? setInterval(() => {
        new Logger(CatalogCache.name).log(
          JSON.stringify({
            ...this.diagnostics,
            localEntries: this.localEntries.size,
            localPayloadBytes: this.localBytes,
          }),
        );
      }, 60_000).unref()
    : undefined;

  constructor(private readonly database: DataSource) {}

  async invalidateAll(): Promise<void> {
    await this.database.query(
      "UPDATE public.catalog_cache_revisions SET revision = gen_random_uuid() WHERE scope = 'epoch'",
    );
    if (this.diagnostics) this.diagnostics.manualInvalidations++;
  }

  async read(
    scope: string,
    load: () => Promise<unknown>,
    markHit: () => void,
  ): Promise<unknown> {
    const metrics =
      this.diagnostics?.[scope.startsWith('/page/') ? 'page' : 'component'];
    const fallback = () => {
      if (metrics) metrics.fallbacks++;
      return load();
    };
    if (Date.now() < this.retryAfter) return fallback();

    let stamp: { epoch: string; revision: string } | undefined;
    try {
      [stamp] = await this.database.query(
        `SELECT epoch.revision AS epoch, resource.revision
         FROM public.catalog_cache_revisions AS epoch
         JOIN public.catalog_cache_revisions AS resource ON resource.scope = $1
         WHERE epoch.scope = 'epoch'`,
        [scope],
      );
    } catch {
      return fallback();
    }
    // A miss for an unknown identifier must not allocate a Redis key.
    if (!stamp) return fallback();

    const key = `catalog:v2:{${stamp.epoch}:-:${scope}:${stamp.revision}}`;
    const local = this.localEnabled ? this.localValue(key) : undefined;
    if (local !== undefined) {
      if (metrics) metrics.localHits++;
      markHit();
      return JSON.parse(local);
    }
    const ticket = await this.redis((signal) => this.acquire(key, signal));
    if (!ticket) return fallback();
    if ('value' in ticket) {
      try {
        const value: unknown = JSON.parse(ticket.value);
        if (Array.isArray(value)) {
          if (metrics) metrics.redisHits++;
          this.remember(key, ticket.value);
          markHit();
          return value;
        }
      } catch {
        // A malformed cache record should have no effect on the database response.
      }
      return fallback();
    }

    if (metrics) metrics.misses++;
    const fillStarted = metrics ? performance.now() : 0;
    try {
      const value = await load();
      if (Array.isArray(value)) {
        const encoded = JSON.stringify(value);
        if (Buffer.byteLength(encoded) <= maxValueBytes) {
          const published = await this.redis(() =>
            this.client.eval(publishAndRelease, {
              keys: [ticket.lease, ticket.key],
              arguments: [ticket.owner, encoded],
            }),
          );
          if (published === 1) {
            if (metrics) {
              metrics.fills++;
              metrics.fillMs += Math.round(performance.now() - fillStarted);
            }
            this.remember(key, encoded);
          }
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

  private localValue(key: string): string | undefined {
    const entry = this.localEntries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.forget(key, entry);
      return undefined;
    }
    this.localEntries.delete(key);
    this.localEntries.set(key, entry);
    return entry.value;
  }

  private remember(key: string, value: string): void {
    if (!this.localEnabled) return;
    const bytes = Buffer.byteLength(value);
    if (bytes > maxValueBytes) return;
    const previous = this.localEntries.get(key);
    if (previous) this.forget(key, previous);
    this.localEntries.set(key, {
      value,
      bytes,
      expiresAt: Date.now() + localTtlMs,
    });
    this.localBytes += bytes;
    for (const [oldKey, entry] of this.localEntries) {
      if (
        this.localBytes <= localMaxBytes &&
        this.localEntries.size <= localMaxEntries
      )
        break;
      this.forget(oldKey, entry);
    }
  }

  private forget(key: string, entry: LocalEntry): void {
    this.localEntries.delete(key);
    this.localBytes -= entry.bytes;
  }

  private async acquire(
    key: string,
    signal: AbortSignal,
  ): Promise<Ticket | undefined> {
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
        await this.client.eval(releaseLease, {
          keys: [lease],
          arguments: [owner],
        });
        return { value: settled };
      }
      if (attempt < 4) await delay(20, undefined, { signal });
    }
    // A competing loader still owns the lease. Give it two read-only
    // publication checks inside the existing 180 ms Redis deadline.
    for (const ms of [30, 30]) {
      await delay(ms, undefined, { signal });
      signal.throwIfAborted();
      const published = await this.client.get(key);
      if (published !== null) return { value: published };
    }
    return undefined;
  }

  private release(ticket: Exclude<Ticket, { value: string }>) {
    return this.redis(() =>
      this.client.eval(releaseLease, {
        keys: [ticket.lease],
        arguments: [ticket.owner],
      }),
    );
  }

  private async redis<T>(
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T | undefined> {
    if (this.stopped || Date.now() < this.retryAfter) return undefined;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const command = async () => {
        if (!this.client.isReady) {
          this.connecting ??= this.client.connect().finally(() => {
            this.connecting = undefined;
          });
          await this.connecting;
        }
        abort.signal.throwIfAborted();
        return operation(abort.signal);
      };
      return await Promise.race([
        command(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Catalog Redis deadline')),
            redisDeadlineMs,
          );
        }),
      ]);
    } catch {
      if (this.diagnostics) this.diagnostics.redisErrors++;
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
    clearInterval(this.diagnosticsTimer);
    this.localEntries.clear();
    this.localBytes = 0;
    if (this.client.isOpen) this.client.destroy();
  }
}

@Global()
@Module({ providers: [CatalogCache], exports: [CatalogCache] })
export class CatalogCacheModule {}
