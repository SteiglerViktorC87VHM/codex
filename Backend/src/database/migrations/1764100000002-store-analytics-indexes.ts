import { MigrationInterface, QueryRunner } from 'typeorm';

export const analyticsIndexes = [
  'CREATE INDEX "IDX_orders_store_id" ON "orders" ("store_id")',
  'CREATE INDEX "IDX_order_items_order_id" ON "order_items" ("order_id")',
  'CREATE INDEX "IDX_products_store_id" ON "products" ("storeId")',
];

export class StoreAnalyticsIndexes1764100000002 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const query of analyticsIndexes) await queryRunner.query(query);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_products_store_id"');
    await queryRunner.query('DROP INDEX "IDX_order_items_order_id"');
    await queryRunner.query('DROP INDEX "IDX_orders_store_id"');
  }
}
