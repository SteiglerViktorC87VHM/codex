import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProductOptionsIndex1764100000007 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX "IDX_products_store_name_id" ON "products" ("storeId", "name", "id")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_products_store_name_id"');
  }
}
