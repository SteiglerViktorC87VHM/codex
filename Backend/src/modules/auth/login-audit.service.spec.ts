import { Repository } from 'typeorm';
import { LoginAuditLog } from './entities/login-audit-log.entity';
import { LoginAuditService } from './login-audit.service';

describe('LoginAuditService client address', () => {
  const service = new LoginAuditService({} as Repository<LoginAuditLog>);

  it('uses the address established by Express instead of reading raw forwarding headers', () => {
    expect(
      service.extractIp({
        ip: '::ffff:192.0.2.30',
        headers: { 'x-forwarded-for': '192.0.2.80', 'x-real-ip': '192.0.2.81' },
      }),
    ).toBe('192.0.2.30');
  });

  it('accepts a socket address and rejects non-IP inputs', () => {
    expect(
      service.extractIp({ socket: { remoteAddress: '2001:db8::1' } }),
    ).toBe('2001:db8::1');
    expect(service.extractIp({ ip: 'synthetic.invalid' })).toBeNull();
  });
});

describe('LoginAuditService geolocation responses', () => {
  const service = new LoginAuditService({} as Repository<LoginAuditLog>);
  afterEach(() => jest.restoreAllMocks());

  it('uses valid strings and drops non-text fields before persisting audit metadata', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        success: true,
        country: 'Fixture',
        region: { name: 'Unexpected shape' },
        city: 12,
      }),
    );
    await expect(service.resolveGeoLocation('192.0.2.1')).resolves.toEqual({
      country: 'Fixture',
      region: null,
      city: null,
    });
  });
});

describe('successful session requires durable login audit', () => {
  it.each([undefined, { action: 'login' as const, provider: 'google' }])(
    'blocks session issuance on database failure (%j)',
    async (external) => {
      const service = new LoginAuditService({
        create: jest.fn(),
        save: jest.fn().mockRejectedValue(new Error('db')),
      } as unknown as Repository<LoginAuditLog>);
      await expect(
        service.recordLoginAttempt({ req: {}, success: true, external }),
      ).rejects.toMatchObject({ status: 503 });
    },
  );
});

it('avoids forwarding public IP by default and discards raw user agent', async () => {
  const original = process.env.LOGIN_GEO_LOOKUP;
  delete process.env.LOGIN_GEO_LOOKUP;
  const create = jest.fn();
  const svc = new LoginAuditService({
    create,
    save: jest.fn(),
  } as unknown as Repository<LoginAuditLog>);
  const resolve = jest.spyOn(svc, 'resolveGeoLocation');
  try {
    await svc.recordLoginAttempt({
      req: {
        ip: '192.0.2.1',
        headers: { 'user-agent': 'Mozilla/5.0 private' },
      },
      success: true,
    });
    expect(resolve).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ userAgent: null }),
    );
  } finally {
    if (original !== undefined) process.env.LOGIN_GEO_LOOKUP = original;
  }
});

it.each(['link', 'unlink'] as const)(
  'rejects %s if the transaction cannot log the change',
  async (action) => {
    const save = jest.fn().mockRejectedValue(new Error('db'));
    const fallback = jest.fn();
    const service = new LoginAuditService({
      create: jest.fn(),
      save: fallback,
    } as unknown as Repository<LoginAuditLog>);
    await expect(
      service.recordLoginAttempt(
        { req: {}, success: true, external: { provider: 'google', action } },
        {
          getRepository: () => ({ save }),
        } as unknown as import('typeorm').EntityManager,
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(save).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
  },
);
