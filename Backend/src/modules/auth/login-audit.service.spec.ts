import { Repository } from 'typeorm';
import { LoginAuditLog } from './entities/login-audit-log.entity';
import { LoginAuditService } from './login-audit.service';

describe('LoginAuditService client address', () => {
  const service = new LoginAuditService({} as Repository<LoginAuditLog>);

  it('uses the address established by Express instead of reading raw forwarding headers', () => {
    expect(service.extractIp({
      ip: '::ffff:192.0.2.30',
      headers: { 'x-forwarded-for': '192.0.2.80', 'x-real-ip': '192.0.2.81' },
    })).toBe('192.0.2.30');
  });

  it('accepts a socket address and rejects non-IP inputs', () => {
    expect(service.extractIp({ socket: { remoteAddress: '2001:db8::1' } })).toBe('2001:db8::1');
    expect(service.extractIp({ ip: 'synthetic.invalid' })).toBeNull();
  });
});
