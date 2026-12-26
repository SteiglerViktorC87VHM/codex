-- PostgreSQL 15. Read-only, aggregate counts. No end-user fields.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SELECT now() AT TIME ZONE 'UTC' AS utc,
 current_setting('max_connections')::int AS instance_max,
 count(*) FILTER (WHERE backend_type='client backend') AS client_connections,
 count(*) FILTER (WHERE datname=current_database()) AS current_db_sessions,
 count(*) FILTER (WHERE datname=current_database() AND state='active') AS db_active,
 count(*) FILTER (WHERE datname=current_database() AND wait_event_type='Lock') AS lock_waits,
 count(*) FILTER (WHERE datname=current_database() AND state='idle in transaction') AS idle_in_tx,
 count(*) FILTER (WHERE datname=current_database() AND ssl) AS tls_sessions
 FROM pg_stat_activity LEFT JOIN pg_stat_ssl USING(pid);
SELECT count(*) AS audit_pending,
 count(*) FILTER (WHERE "createdAt"<now()-interval '5 minutes') AS audit_delayed
 FROM audit_pending;
SELECT count(*) AS expired_reservations,
 count(*) FILTER (WHERE expires_at<now()-interval '15 minutes') AS overdue_15m
 FROM product_reservations WHERE expires_at<now();
SELECT
 count(*) FILTER (WHERE status='PENDING' AND "paymentMethod"='card' AND payment_attempt_expires_at<now()) AS payment_due,
 count(*) FILTER (WHERE invoice_attempt_state='RECONCILIATION_REQUIRED') AS invoice_reconcile,
 count(*) FILTER (WHERE invoice_attempt_state='IN_FLIGHT' AND invoice_attempt_started_at<now()-interval '5 minutes') AS invoice_late
 FROM orders;
SELECT count(*) FILTER (WHERE tracker_id IS NULL AND created_at<now()-interval '5 minutes') AS shipping_unresolved FROM shipping_attempts;
ROLLBACK;
