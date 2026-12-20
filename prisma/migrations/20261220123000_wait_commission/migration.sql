-- Commission and captain earning now cover delivery plus billed wait.
-- Snapshots are immutable, so an uncollected current snapshot is replaced
-- by a new row. Collected or settled orders keep the posted split.

ALTER TABLE order_financial_snapshots
  DROP CONSTRAINT order_financial_snapshots_arithmetic_chk;

WITH candidates AS (
  SELECT
    snapshot.id,
    snapshot.order_id,
    snapshot.sequence,
    snapshot.currency_code,
    snapshot.items_subtotal,
    snapshot.wait_fee,
    snapshot.delivery_fee,
    snapshot.customer_total,
    snapshot.commission_rate,
    snapshot.commission_rule_id,
    snapshot.captured_by_id,
    CEIL((snapshot.delivery_fee + snapshot.wait_fee) * snapshot.commission_rate) AS next_commission
  FROM orders AS ord
  JOIN order_financial_snapshots AS snapshot
    ON snapshot.id = ord.current_snapshot_id
  WHERE snapshot.wait_fee > 0
    AND snapshot.captain_delivery_earning = snapshot.delivery_fee - snapshot.commission_amount
    AND ord.commission_settled_at IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM customer_collections AS collection
      WHERE collection.order_id = ord.id
        AND collection.status <> 'REVERSED'
    )
),
inserted AS (
  INSERT INTO order_financial_snapshots (
    order_id,
    sequence,
    currency_code,
    items_subtotal,
    wait_fee,
    delivery_fee,
    customer_total,
    commission_rate,
    commission_amount,
    captain_delivery_earning,
    commission_rule_id,
    reason,
    captured_by_id
  )
  SELECT
    order_id,
    sequence + 1,
    currency_code,
    items_subtotal,
    wait_fee,
    delivery_fee,
    customer_total,
    commission_rate,
    next_commission,
    (delivery_fee + wait_fee) - next_commission,
    commission_rule_id,
    'احتساب العمولة على التوصيل والانتظار',
    captured_by_id
  FROM candidates
  RETURNING id, order_id
)
UPDATE orders AS ord
SET current_snapshot_id = inserted.id
FROM inserted
WHERE ord.id = inserted.order_id;

ALTER TABLE order_financial_snapshots
  ADD CONSTRAINT order_financial_snapshots_arithmetic_chk CHECK (
    currency_code = 'SYP'
    AND items_subtotal >= 0
    AND wait_fee >= 0
    AND delivery_fee >= 0
    AND commission_amount >= 0
    AND commission_amount <= delivery_fee + wait_fee
    AND customer_total = items_subtotal + wait_fee + delivery_fee
    AND captain_delivery_earning >= 0
    AND (
      captain_delivery_earning = delivery_fee + wait_fee - commission_amount
      OR captain_delivery_earning = delivery_fee - commission_amount
    )
    AND commission_rate >= 0
    AND commission_rate <= 1
    AND sequence >= 1
  );
