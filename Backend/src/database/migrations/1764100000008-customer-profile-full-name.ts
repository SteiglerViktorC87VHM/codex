import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CustomerProfileFullName1764100000008 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "users" ADD COLUMN "fullName" character varying(120)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "users" DROP COLUMN "fullName"');
  }
}
