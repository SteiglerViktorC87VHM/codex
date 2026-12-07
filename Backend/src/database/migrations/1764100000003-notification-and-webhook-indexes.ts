import { MigrationInterface, QueryRunner } from 'typeorm';

export const notificationAndWebhookIndexes = [
  'CREATE INDEX "IDX_notifications_user_created_at" ON "notifications" ("user_id", "created_at")',
  'CREATE INDEX "IDX_webhook_events_created_at_id" ON "webhook_events" ("created_at", "id")',
];

export class NotificationAndWebhookIndexes1764100000003 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const query of notificationAndWebhookIndexes)
      await queryRunner.query(query);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_webhook_events_created_at_id"');
    await queryRunner.query('DROP INDEX "IDX_notifications_user_created_at"');
  }
}
