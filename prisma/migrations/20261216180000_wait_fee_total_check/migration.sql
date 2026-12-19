ALTER TABLE order_financial_snapshots
  DROP CONSTRAINT order_financial_snapshots_arithmetic_chk;

ALTER TABLE order_financial_snapshots
  ADD CONSTRAINT order_financial_snapshots_arithmetic_chk CHECK (
    currency_code = 'SYP'
    AND items_subtotal >= 0
    AND wait_fee >= 0
    AND delivery_fee >= 0
    AND commission_amount >= 0
    AND commission_amount <= delivery_fee
    AND customer_total = items_subtotal + wait_fee + delivery_fee
    AND captain_delivery_earning = delivery_fee - commission_amount
    AND commission_rate >= 0
    AND commission_rate <= 1
    AND sequence >= 1
  );
