-- Operator-only. Repeat until pending = 0 after repairing the audit writer.
BEGIN;
WITH picked AS (
  SELECT id FROM audit_pending ORDER BY "createdAt", id
  LIMIT 500 FOR UPDATE SKIP LOCKED
), batch AS (
  DELETE FROM audit_pending USING picked WHERE audit_pending.id = picked.id
  RETURNING audit_pending.*
)
INSERT INTO audit_logs (id,"actorUserId","actorRole","storeId",action,"entityType","entityId",metadata,"ipAddress","createdAt")
SELECT id,"actorUserId","actorRole","storeId",action,"entityType","entityId",metadata,"ipAddress","createdAt"
FROM batch ON CONFLICT (id) DO NOTHING;
SELECT count(*) AS pending FROM audit_pending;
COMMIT;
