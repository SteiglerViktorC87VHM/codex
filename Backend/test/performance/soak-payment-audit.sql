-- Read-only post-run check for the dedicated mixed-soak fixture database.
BEGIN READ ONLY;

WITH card_orders AS (
  SELECT id, total, status, stripe_payment_intent_id, invoice_attempt_state,
    invoice_payment_method, invoice_provider_document_id, "invoiceNumber"
  FROM orders
  WHERE "paymentMethod" = 'card'
), webhook_audits AS (
  SELECT payload->>'id' AS event_id,
    payload #>> '{data,object,id}' AS payment_intent_id,
    payload #>> '{data,object,amount_received}' AS amount_received,
    payload #>> '{data,object,currency}' AS currency,
    payload #>> '{data,object,metadata,order_id}' AS order_id,
    payload #>> '{data,object,metadata,session_id}' AS session_id
  FROM webhook_events
  WHERE event_type = 'payment_intent.succeeded'
), joined AS (
  SELECT w.*, o.id AS saved_order_id, o.stripe_payment_intent_id,
    round(o.total * 100)::text AS saved_amount
  FROM webhook_audits w
  LEFT JOIN card_orders o ON o.id::text = w.order_id
)
SELECT json_build_object(
  'cardOrders', (SELECT count(*) FROM card_orders),
  'distinctIntents', (SELECT count(DISTINCT stripe_payment_intent_id) FROM card_orders),
  'invoiceReady', (SELECT count(*) FROM card_orders WHERE status = 'PROCESSING'
    AND invoice_attempt_state = 'READY' AND invoice_payment_method = 'online_bankcard'),
  'issuedInvoices', (SELECT count(*) FROM card_orders
    WHERE invoice_provider_document_id IS NOT NULL OR "invoiceNumber" IS NOT NULL),
  'webhookAudits', (SELECT count(*) FROM joined),
  'webhookEventIds', (SELECT count(DISTINCT event_id) FROM joined),
  'matchedWebhookOrders', (SELECT count(DISTINCT saved_order_id) FROM joined),
  'inconsistentCallbacks', (SELECT count(*) FROM joined WHERE saved_order_id IS NULL
    OR order_id IS DISTINCT FROM session_id
    OR payment_intent_id IS DISTINCT FROM stripe_payment_intent_id
    OR amount_received IS DISTINCT FROM saved_amount
    OR currency IS DISTINCT FROM 'huf'),
  'crossTenantOrderItems', (SELECT count(*) FROM order_items item
    JOIN orders ord ON ord.id = item.order_id
    JOIN products product ON product.id = item.product_id
    WHERE product."storeId" IS DISTINCT FROM ord.store_id)
);

ROLLBACK;
