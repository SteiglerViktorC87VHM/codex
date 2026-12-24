import { auditMetadata } from './audit-metadata';

describe('Audit data minimisation', () => {
  it.each([
    'password',
    'api_key',
    'clientSecret',
    'authorization',
    'card-number',
    'cvc',
    'webhookSecret',
  ])('redacts nested %s and is idempotent', (key) => {
    const row = { rows: [{ [key]: 'private', quantity: 3 }] };
    const clean = auditMetadata('product', row);
    expect(JSON.stringify(clean)).not.toContain('private');
    expect(clean).toEqual({
      rows: [{ [key]: { redacted: true }, quantity: 3 }],
    });
    expect(auditMetadata('product', clean)).toEqual(clean);
    expect(row.rows[0][key]).toBe('private');
  });
  it('keeps state changes without retaining order contact history', () => {
    const clean = auditMetadata('order', {
      deletedSnapshot: {
        customerEmail: 'private',
        phone: 'private',
        total: 11,
      },
      changes: { address: { before: 'private' }, status: 'PROCESSING' },
    });
    expect(JSON.stringify(clean)).not.toContain('private');
    expect(clean).toMatchObject({
      deletedSnapshot: { total: 11 },
      changes: { status: 'PROCESSING' },
    });
  });
});
