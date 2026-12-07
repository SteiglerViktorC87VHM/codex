import { createClient } from '@keyv/redis';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { Readiness } from './health.module';

jest.mock('@keyv/redis', () => ({ createClient: jest.fn() }));

describe('Readiness dependency probes', () => {
  const database = { query: jest.fn() };
  const redis = {
    isReady: true,
    isOpen: true,
    on: jest.fn(),
    connect: jest.fn(),
    ping: jest.fn(),
    destroy: jest.fn(),
  };
  let readiness: Readiness;

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.useFakeTimers();
    Object.assign(redis, { isReady: true, isOpen: true });
    redis.on.mockReturnValue(redis);
    redis.connect.mockImplementation(() => {
      Object.assign(redis, { isReady: true, isOpen: true });
      return Promise.resolve();
    });
    redis.destroy.mockImplementation(() =>
      Object.assign(redis, { isReady: false, isOpen: false }),
    );
    redis.ping.mockResolvedValue('PONG');
    database.query.mockResolvedValue([{ result: 1 }]);
    jest
      .mocked(createClient)
      .mockImplementation(
        () => redis as unknown as ReturnType<typeof createClient>,
      );
    const module = await Test.createTestingModule({
      providers: [Readiness, { provide: DataSource, useValue: database }],
    }).compile();
    readiness = module.get(Readiness);
  });

  afterEach(() => {
    readiness.onModuleDestroy();
    jest.useRealTimers();
  });

  it('shares one hung PostgreSQL probe across readiness deadlines and recovers after it releases', async () => {
    let release!: () => void;
    const stalled = new Promise<void>((resolve) => {
      release = resolve;
    });
    database.query.mockReturnValueOnce(stalled);
    const first = readiness.check();
    const concurrent = readiness.check();
    await jest.advanceTimersByTimeAsync(1200);
    const unavailable = {
      status: 'unavailable',
      checks: { postgres: 'down', redis: 'up' },
    };
    expect(await Promise.all([first, concurrent])).toEqual([
      unavailable,
      unavailable,
    ]);
    expect(await readiness.check()).toEqual(unavailable);
    expect(database.query).toHaveBeenCalledTimes(1);

    release();
    await jest.advanceTimersByTimeAsync(0);
    expect(await readiness.check()).toEqual({
      status: 'ready',
      checks: { postgres: 'up', redis: 'up' },
    });
    expect(database.query).toHaveBeenCalledTimes(2);
  });

  it('bounds a shared Redis ping, closes the failed connection and reconnects on the next poll', async () => {
    redis.ping.mockReturnValueOnce(new Promise<never>(() => undefined));
    const checks = [readiness.check(), readiness.check()];
    await jest.advanceTimersByTimeAsync(1000);
    const unavailable = {
      status: 'unavailable',
      checks: { postgres: 'up', redis: 'down' },
    };
    expect(await Promise.all(checks)).toEqual([unavailable, unavailable]);
    expect(redis.ping).toHaveBeenCalledTimes(1);
    expect(redis.destroy).toHaveBeenCalledTimes(1);
    expect(await readiness.check()).toEqual({
      status: 'ready',
      checks: { postgres: 'up', redis: 'up' },
    });
    expect(redis.connect).toHaveBeenCalledTimes(1);
  });
});
