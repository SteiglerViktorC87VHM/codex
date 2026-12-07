import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { databaseOptions } from '../src/database/database-options';
import { pruneExpiredAuth } from '../src/database/prune-expired-auth';

describe('PostgreSQL expired authentication maintenance', () => {
  const database = new DataSource(databaseOptions((key) => process.env[key]));
  const userIds = [randomUUID(), randomUUID()];
  const hashes = Array.from({ length: 4 }, () =>
    randomBytes(32).toString('hex'),
  );

  beforeAll(async () => {
    const url = process.env.DATABASE_URL
      ? new URL(process.env.DATABASE_URL)
      : undefined;
    const host = url?.hostname ?? process.env.DATABASE_HOST ?? '';
    const name = url?.pathname.slice(1) ?? process.env.DATABASE_NAME ?? '';
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(host) ||
      !/(?:_test|_e2e|^ci_ecommerce$)$/.test(name)
    ) {
      throw new Error(
        'Authentication maintenance regression requires a local synthetic test database.',
      );
    }
    await database.initialize();
  });
  afterAll(async () => {
    if (!database.isInitialized) return;
    try {
      await database.query(
        'DELETE FROM revoked_access_tokens WHERE token_hash = ANY($1)',
        [hashes],
      );
      await database.query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
    } finally {
      await database.destroy();
    }
  });

  it('only clears expired authentication data and allows concurrent, repeated batches', async () => {
    await database.query(
      `
      INSERT INTO revoked_access_tokens (token_hash, expires_at) VALUES
        ($1, CURRENT_TIMESTAMP - INTERVAL '2 hours'),
        ($2, CURRENT_TIMESTAMP + INTERVAL '15 minutes')
    `,
      hashes.slice(0, 2),
    );
    await database.query(
      `
      INSERT INTO users (id, email, password, "passwordVersion", "passwordResetHash", "passwordResetExpiresAt") VALUES
        ($1::uuid, $1::uuid::text || '@example.test', 'fixture-hash', 5, $3, CURRENT_TIMESTAMP - INTERVAL '2 hours'),
        ($2::uuid, $2::uuid::text || '@example.test', 'fixture-hash', 5, $4, CURRENT_TIMESTAMP + INTERVAL '15 minutes')
    `,
      [...userIds, ...hashes.slice(2)],
    );
    const readTokens = async () =>
      (
        await database.query(
          'SELECT token_hash FROM revoked_access_tokens WHERE token_hash = ANY($1)',
          [hashes.slice(0, 2)],
        )
      ).map((row: { token_hash: string }) => row.token_hash);
    expect(await pruneExpiredAuth(database)).toMatchObject({
      revokedTokens: expect.any(Number),
      passwordResetTokens: expect.any(Number),
    });
    expect(await readTokens()).toEqual(
      expect.arrayContaining(hashes.slice(0, 2)),
    );
    await Promise.all([
      pruneExpiredAuth(database, true),
      pruneExpiredAuth(database, true),
    ]);
    expect(await readTokens()).toEqual([hashes[1]]);
    const accounts: {
      id: string;
      password: string;
      passwordVersion: number;
      passwordResetHash: string | null;
    }[] = await database.query(
      'SELECT id,password,"passwordVersion","passwordResetHash" FROM users WHERE id = ANY($1)',
      [userIds],
    );
    expect(accounts).toEqual(
      expect.arrayContaining([
        {
          id: userIds[0],
          password: 'fixture-hash',
          passwordVersion: 5,
          passwordResetHash: null,
        },
        {
          id: userIds[1],
          password: 'fixture-hash',
          passwordVersion: 5,
          passwordResetHash: hashes[3],
        },
      ]),
    );
    expect(await pruneExpiredAuth(database, true)).toEqual({
      revokedTokens: 0,
      passwordResetTokens: 0,
    });
  });
});
