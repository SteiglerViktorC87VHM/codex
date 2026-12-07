import { MigrationInterface, QueryRunner } from 'typeorm';

export const passwordResetQueries = [
  `ALTER TABLE "users" ADD "passwordVersion" integer NOT NULL DEFAULT '0'`,
  'ALTER TABLE "users" ADD "passwordResetHash" character varying(64)',
  'ALTER TABLE "users" ADD "passwordResetExpiresAt" TIMESTAMP WITH TIME ZONE',
  'CREATE UNIQUE INDEX "UQ_users_password_reset_hash" ON "users" ("passwordResetHash")',
];

export class PasswordReset1764100000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const query of passwordResetQueries) await queryRunner.query(query);
  }

  async down(): Promise<void> {
    throw new Error(
      'Reverting this migration could restore invalidated credentials.',
    );
  }
}
