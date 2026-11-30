import { MigrationInterface, QueryRunner } from 'typeorm';

export class RevokedAccessTokens1764100000005 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "revoked_access_tokens" (
        "token_hash" varchar(64) PRIMARY KEY,
        "expires_at" timestamptz NOT NULL
      );
      CREATE INDEX "IDX_revoked_access_tokens_expiry" ON "revoked_access_tokens" ("expires_at");
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "revoked_access_tokens"');
  }
}
