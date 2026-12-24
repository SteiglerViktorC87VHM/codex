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
