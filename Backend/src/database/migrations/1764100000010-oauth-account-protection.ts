import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OAuthAccountProtection1764100000010 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX "IDX_users_email_folded" ON "users" (lower(email))',
    );
    await queryRunner.query(`
      CREATE FUNCTION enforce_new_user_email_case() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'UPDATE' AND NEW.email = OLD.email THEN
          RETURN NEW;
        END IF;
        PERFORM pg_advisory_xact_lock(hashtextextended('oauth-email:' || lower(NEW.email), 0));
        IF EXISTS (SELECT 1 FROM "users" WHERE lower(email) = lower(NEW.email) AND id IS DISTINCT FROM NEW.id) THEN
          RAISE unique_violation USING CONSTRAINT = 'UQ_users_email_folded', MESSAGE = 'Account email already exists';
        END IF;
        RETURN NEW;
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "TR_users_email_folded" BEFORE INSERT OR UPDATE OF email ON "users"
      FOR EACH ROW EXECUTE FUNCTION enforce_new_user_email_case()
    `);
    await queryRunner.query(`
      ALTER TABLE "login_audit_logs"
        ADD COLUMN "externalAction" varchar(16),
        ADD COLUMN "externalProvider" varchar(24)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const rows: unknown = await queryRunner.query(
      'SELECT 1 FROM "login_audit_logs" WHERE "externalAction" IS NOT NULL LIMIT 1',
    );
    if (Array.isArray(rows) && rows.length)
      throw new Error('External sign-in audit data prevents rollback.');
    await queryRunner.query(
      'ALTER TABLE "login_audit_logs" DROP COLUMN "externalProvider", DROP COLUMN "externalAction"',
    );
    await queryRunner.query('DROP TRIGGER "TR_users_email_folded" ON "users"');
    await queryRunner.query('DROP FUNCTION enforce_new_user_email_case()');
    await queryRunner.query('DROP INDEX "IDX_users_email_folded"');
  }
}
