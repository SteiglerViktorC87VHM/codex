-- Read-only verification of the signed-in cash checkout from browser-acceptance.cjs.
-- Supply store_id, order_id and product_id from database-fixture.json as psql variables.
BEGIN READ ONLY;
SELECT json_build_object(
  'order_count', (SELECT count(*) FROM orders WHERE store_id = :'store_id'),
  'item_count', (SELECT count(*) FROM order_items WHERE order_id = :'order_id' AND product_id = :'product_id'),
  'units', (SELECT sum(quantity) FROM order_items WHERE order_id = :'order_id'),
  'stock', (SELECT stock FROM products WHERE id = :'product_id'),
  'attempt_count', (SELECT count(*) FROM checkout_attempts WHERE order_id = :'order_id'),
  'cash_without_provider', (SELECT "paymentMethod" = 'cash' AND stripe_payment_intent_id IS NULL
                             FROM orders WHERE id = :'order_id'),
  'no_coupon', (SELECT coupon_id IS NULL FROM orders WHERE id = :'order_id')
);
ROLLBACK;
