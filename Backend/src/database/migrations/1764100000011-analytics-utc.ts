import { MigrationInterface, QueryRunner } from 'typeorm';

export class AnalyticsUtc1764100000011 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await this.convert(queryRunner, 'timestamptz');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await this.convert(queryRunner, 'timestamp without time zone');
  }

  private async convert(queryRunner: QueryRunner, type: string): Promise<void> {
    // The previous schema used UTC wall time. Never use the session time zone.
    for (const [table, column] of [
      ['orders', 'created_at'],
      ['users', 'createdAt'],
      ['stores', 'createdAt'],
    ]) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE ${type} USING "${column}" AT TIME ZONE 'UTC'`,
      );
    }
  }
}
