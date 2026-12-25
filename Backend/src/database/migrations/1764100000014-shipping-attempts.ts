import { MigrationInterface, QueryRunner } from 'typeorm';
export class ShippingAttempts1764100000014 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`CREATE TABLE shipping_attempts (
 order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 store_id uuid NOT NULL, installation_id uuid NOT NULL,
 tracking_code varchar(80) NOT NULL, carrier varchar(50) NOT NULL,
 tracker_id varchar(84), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(store_id, carrier, tracking_code), UNIQUE(store_id,tracker_id)
 )`);
  }
  async down(runner: QueryRunner) {
    await runner.query('LOCK TABLE shipping_attempts IN ACCESS EXCLUSIVE MODE');
    const rows: unknown = await runner.query(
      'SELECT 1 FROM shipping_attempts LIMIT 1',
    );
    if (!Array.isArray(rows) || rows.length)
      throw new Error('Shipping records must be retained.');
    await runner.query('DROP TABLE shipping_attempts');
  }
}
