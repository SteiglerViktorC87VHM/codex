import { MigrationInterface, QueryRunner } from 'typeorm';

export const revokedAccessTokenQueries = [
  'CREATE TABLE "revoked_access_tokens" ("token_hash" character varying(64) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "revoked_access_tokens_pkey" PRIMARY KEY ("token_hash"))',
  'CREATE INDEX "IDX_revoked_access_tokens_expiry" ON "revoked_access_tokens" ("expires_at")',
];

export class RevokedAccessTokens1764100000005 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const query of revokedAccessTokenQueries)
      await queryRunner.query(query);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "revoked_access_tokens"');
  }
}
