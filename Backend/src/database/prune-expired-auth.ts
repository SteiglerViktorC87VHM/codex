import type { DataSource } from 'typeorm';

interface ExpiredAuthCounts {
  revokedTokens: number;
  passwordResetTokens: number;
}

export async function pruneExpiredAuth(
  source: DataSource,
  apply = false,
): Promise<ExpiredAuthCounts> {
  const cutoff = "CURRENT_TIMESTAMP - INTERVAL '1 hour'";
  const rows: ExpiredAuthCounts[] = await source.query(
    apply
      ? `
    WITH expired_revocations AS (
      SELECT token_hash FROM revoked_access_tokens
      WHERE expires_at <= ${cutoff}
      ORDER BY expires_at, token_hash LIMIT 500 FOR UPDATE SKIP LOCKED
    ), deleted AS (
      DELETE FROM revoked_access_tokens
      WHERE token_hash IN (SELECT token_hash FROM expired_revocations)
      RETURNING 1
    ), expired_resets AS (
      SELECT id FROM users
      WHERE "passwordResetHash" IS NOT NULL AND "passwordResetExpiresAt" <= ${cutoff}
      ORDER BY "passwordResetExpiresAt", id LIMIT 500 FOR UPDATE SKIP LOCKED
    ), cleared AS (
      UPDATE users SET "passwordResetHash" = NULL, "passwordResetExpiresAt" = NULL
      WHERE id IN (SELECT id FROM expired_resets)
      RETURNING 1
    )
    SELECT (SELECT count(*)::int FROM deleted) AS "revokedTokens",
           (SELECT count(*)::int FROM cleared) AS "passwordResetTokens"
  `
      : `
    SELECT (SELECT count(*)::int FROM revoked_access_tokens WHERE expires_at <= ${cutoff}) AS "revokedTokens",
           (SELECT count(*)::int FROM users WHERE "passwordResetHash" IS NOT NULL
              AND "passwordResetExpiresAt" <= ${cutoff}) AS "passwordResetTokens"
  `,
  );
  return rows[0];
}
