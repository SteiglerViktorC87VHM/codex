import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExternalIdentities1764100000009 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "users" ALTER COLUMN "password" DROP NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE "users" ADD COLUMN "disabledAt" timestamptz',
    );
    await queryRunner.query(`
      CREATE TABLE "external_identities" (
        "provider" varchar(24) NOT NULL,
        "subject" varchar(320) NOT NULL,
        "user_id" uuid NOT NULL,
        PRIMARY KEY ("provider", "subject"),
        CONSTRAINT "FK_external_identities_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_external_identities_user_id" ON "external_identities" ("user_id")',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_external_identities_user_provider" ON "external_identities" ("user_id", "provider")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Refuse to drop sign-in data or restore a constraint over accounts without a password.
    const rows: unknown = await queryRunner.query(`
      SELECT 1 FROM "external_identities"
      UNION ALL SELECT 1 FROM "users" WHERE "password" IS NULL OR "disabledAt" IS NOT NULL
      LIMIT 1
    `);
    if (Array.isArray(rows) && rows.length)
      throw new Error(
        'External sign-in or account status data prevents rollback.',
      );
    await queryRunner.query('DROP TABLE "external_identities"');
    await queryRunner.query('ALTER TABLE "users" DROP COLUMN "disabledAt"');
    await queryRunner.query(
      'ALTER TABLE "users" ALTER COLUMN "password" SET NOT NULL',
    );
  }
}
