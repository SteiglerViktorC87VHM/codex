import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  finishBuilderRevision,
  parseBuilderRevision,
} from './builder-revision';

const epoch = '00000000-0000-4000-8000-000000000001';
const before = `${epoch}:00000000-0000-4000-8000-000000000002`;
const after = `${epoch}:00000000-0000-4000-8000-000000000003`;

it('distinguishes legacy requests and valid tokens from an invalid Builder revision header', () => {
  expect(parseBuilderRevision(undefined)).toBeUndefined();
  expect(parseBuilderRevision(before)).toBe(before);
  for (const invalid of ['', epoch, `${before}, ${after}`]) {
    expect(() => parseBuilderRevision(invalid)).toThrow(BadRequestException);
  }
});

describe('publishing a Builder revision', () => {
  function transaction(current: string) {
    const query = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ revision: current }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ revision: after }]);
    return { query, manager: { query } as unknown as EntityManager };
  }

  it('rejects a newer revision while holding the store lock, before the pending revision is published', async () => {
    const { query, manager } = transaction(after);
    await expect(
      finishBuilderRevision(manager, 'shop', before),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('FOR UPDATE'),
      ['/builder/store/shop'],
    );
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('returns the committed version after PostgreSQL flushes the deferred revision', async () => {
    const { query, manager } = transaction(before);
    await expect(finishBuilderRevision(manager, 'shop', before)).resolves.toBe(
      after,
    );
    expect(query).toHaveBeenNthCalledWith(
      4,
      'SET CONSTRAINTS public.catalog_flush_revisions IMMEDIATE',
    );
    expect(query).toHaveBeenNthCalledWith(
      5,
      expect.stringContaining('AS revision'),
      ['/builder/store/shop', '00000000-0000-0000-0000-000000000000'],
    );
  });
});
