import { MigrationInterface, QueryRunner } from 'typeorm';

export class PaymentBinding1764100000013 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE orders ADD COLUMN payment_provider_key varchar(64)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('LOCK TABLE orders IN ACCESS EXCLUSIVE MODE');
    const rows: unknown = await queryRunner.query(
      "SELECT 1 FROM orders WHERE payment_provider_key <> 'stripe-payment' LIMIT 1",
    );
    if (!Array.isArray(rows) || rows.length)
      throw new Error(
        'Non-legacy payment attempts require their provider binding.',
      );
    await queryRunner.query(
      'ALTER TABLE orders DROP COLUMN payment_provider_key',
    );
  }
}
