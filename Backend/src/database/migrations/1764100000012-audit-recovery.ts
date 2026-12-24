import { MigrationInterface, QueryRunner } from 'typeorm';

export class AuditRecovery1764100000012 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE audit_pending (
      LIKE audit_logs INCLUDING DEFAULTS, PRIMARY KEY (id)
    )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `LOCK TABLE audit_pending IN ACCESS EXCLUSIVE MODE`,
    );
    const rows: unknown = await queryRunner.query(
      'SELECT 1 FROM audit_pending LIMIT 1',
    );
    if (!Array.isArray(rows) || rows.length) throw new Error('Replay pending audits before rollback.');
    await queryRunner.query('DROP TABLE audit_pending');
  }
}
