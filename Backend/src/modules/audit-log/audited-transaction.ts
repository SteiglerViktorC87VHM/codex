import { randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { EntityManager, DataSource } from 'typeorm';
import type { AuditLogService, RecordAuditLogInput } from './audit-log.service';
import { auditMetadata } from './audit-metadata';

export const deliverPending = `WITH picked AS (
  SELECT id FROM audit_pending WHERE ($1::uuid IS NULL OR id = $1)
  ORDER BY "createdAt",id LIMIT 500 FOR UPDATE SKIP LOCKED
), batch AS (
  DELETE FROM audit_pending USING picked WHERE audit_pending.id=picked.id
  RETURNING audit_pending.*
)
INSERT INTO audit_logs (id,"actorUserId","actorRole","storeId",action,"entityType","entityId",metadata,"ipAddress","createdAt")
SELECT id,"actorUserId","actorRole","storeId",action,"entityType","entityId",metadata,"ipAddress","createdAt"
FROM batch ON CONFLICT (id) DO NOTHING`;

// Store the sanitized event before commit. Publishing can then fail, be interrupted,
// or race the recovery job without losing the event or creating a duplicate.
export async function auditedTransaction<T>(
  db: EntityManager | DataSource,
  audit: AuditLogService,
  work: (
    manager: EntityManager,
    emit: (event: RecordAuditLogInput) => void,
  ) => Promise<T>,
): Promise<T> {
  const events: (RecordAuditLogInput & { pendingId: string })[] = [];
  const result = await db.transaction(async (manager) => {
    const value = await work(manager, (event) => {
      events.push({ ...event, pendingId: randomUUID() });
    });
    for (const e of events) {
      const actor = e.user;
      const roles = actor?.role || actor?.roles;
      const role: unknown = Array.isArray(roles) ? roles[0] : roles;
      try {
        await manager.query(
          `INSERT INTO audit_pending
          (id,"actorUserId","actorRole","storeId",action,"entityType","entityId",metadata,"ipAddress")
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            e.pendingId,
            actor?.userId || actor?.sub || actor?.id || null,
            typeof role === 'string' && role ? role : null,
            e.storeId ?? null,
            e.action,
            e.entityType,
            e.entityId ?? null,
            auditMetadata(e.entityType, e.metadata ?? {}),
            e.ipAddress ?? null,
          ],
        );
      } catch {
        throw new ServiceUnavailableException(
          'Az esemény nem rögzíthető. A változtatást visszavontuk.',
        );
      }
    }
    return value;
  });
  for (const event of events) {
    try {
      await audit.record(event);
    } catch {
      console.warn('Az auditnapló helyreállításra vár.');
    }
  }
  return result;
}
