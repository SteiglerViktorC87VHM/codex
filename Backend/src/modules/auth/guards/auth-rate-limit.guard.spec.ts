import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { AuthRateLimitGuard } from './auth-rate-limit.guard';

const redis = {
  isReady: true,
  on: jest.fn().mockReturnThis(),
  eval: jest.fn(),
  connect: jest.fn(),
  isOpen: true,
  destroy: jest.fn(),
};

jest.mock('@keyv/redis', () => ({ createClient: () => redis }));

describe('AuthRateLimitGuard', () => {
  const setHeader = jest.fn();
  const context = {
    getHandler: () => function login() {},
    switchToHttp: () => ({
      getRequest: () => ({ ip: '127.0.0.1' }),
      getResponse: () => ({ setHeader }),
    }),
  } as unknown as ExecutionContext;

  beforeEach(() => jest.clearAllMocks());

  it('allows requests up to the Redis limit and rejects later requests with Retry-After', async () => {
    redis.eval.mockResolvedValueOnce(30).mockResolvedValueOnce(31);
    const guard = new AuthRateLimitGuard();
    await expect(guard.canActivate(context)).resolves.toBe(true);
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      status: 429,
    });
    expect(setHeader).toHaveBeenCalledWith('Retry-After', 60);
  });

  it('returns service unavailable if the shared limiter cannot be reached', async () => {
    redis.eval.mockRejectedValueOnce(new Error('Synthetic Redis failure'));
    await expect(
      new AuthRateLimitGuard().canActivate(context),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(redis.destroy).toHaveBeenCalledTimes(1);
  });

  it('fails closed within the deadline when Redis stalls during its initial handshake', async () => {
    jest.useFakeTimers();
    redis.isReady = false;
    redis.connect.mockReturnValueOnce(new Promise(() => {}));
    try {
      const result = expect(
        new AuthRateLimitGuard().canActivate(context),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      await jest.advanceTimersByTimeAsync(1000);
      await result;
      expect(redis.destroy).toHaveBeenCalledTimes(1);
      expect(redis.eval).not.toHaveBeenCalled();
    } finally {
      redis.isReady = true;
      jest.useRealTimers();
    }
  });
});
