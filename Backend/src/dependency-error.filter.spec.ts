import { ConflictException } from '@nestjs/common';
import { isDependencyOutage } from './dependency-error.filter';
describe('dependency transport classifier', () => {
  it.each([
    'ECONNRESET',
    'ECONNREFUSED',
    '57P01',
    '08006',
    '53300',
    'ETIMEDOUT',
  ])('recognizes %s', (code) => {
    const driverError = Object.assign(new Error('private'), { code });
    expect(isDependencyOutage(driverError)).toBe(true);
    expect(
      isDependencyOutage(Object.assign(new Error(), { driverError })),
    ).toBe(true);
  });
  it('distinguishes an interrupted query from a failed constraint and preserves HTTP status', () => {
    expect(
      isDependencyOutage(new Error('Connection terminated unexpectedly')),
    ).toBe(true);
    expect(
      isDependencyOutage(
        Object.assign(new Error('duplicate key'), { code: '23505' }),
      ),
    ).toBe(false);
    expect(
      isDependencyOutage(
        new ConflictException('Connection terminated unexpectedly'),
      ),
    ).toBe(false);
    expect(isDependencyOutage(new Error('bug'))).toBe(false);
  });
});
