-- Constraints Prisma cannot express. Appended to the init migration.
-- Do not drop these objects in a later migration.

ALTER TABLE users
  ADD CONSTRAINT users_username_chk CHECK (
    username = lower(username)
    AND username ~ '^[a-z0-9][a-z0-9._-]{1,62}$'
    AND char_length(btrim(display_name)) > 0
    AND char_length(password_hash) > 0
  );

ALTER TABLE company_settings
  ADD CONSTRAINT company_settings_singleton_chk CHECK (
    id = 'default'
    AND currency_code = 'SYP'
    AND currency_scale = 0
    AND business_day_start_minute BETWEEN 0 AND 1439
    AND char_length(timezone) > 0
  );

ALTER TABLE captain_profiles
  ADD CONSTRAINT captain_profiles_limit_chk CHECK (max_active_orders >= 1);

ALTER TABLE commission_rules
  ADD CONSTRAINT commission_rules_shape_chk CHECK (
    rate >= 0
    AND rate <= 1
    AND (effective_to IS NULL OR effective_to >= effective_from)
    AND (
      (scope = 'COMPANY' AND captain_id IS NULL)
      OR (scope = 'CAPTAIN' AND captain_id IS NOT NULL)
    )
  );

ALTER TABLE order_financial_snapshots
  ADD CONSTRAINT order_financial_snapshots_arithmetic_chk CHECK (
    currency_code = 'SYP'
    AND items_subtotal >= 0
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

ALTER TABLE order_items
  ADD CONSTRAINT order_items_amount_chk CHECK (
    quantity >= 1
    AND line_amount >= 0
  );

ALTER TABLE daily_custodies
  ADD CONSTRAINT daily_custodies_amount_chk CHECK (
    currency_code = 'SYP'
    AND opening_balance >= 0
  );

ALTER TABLE custody_movements
  ADD CONSTRAINT custody_movements_shape_chk CHECK (
    currency_code = 'SYP'
    AND (
      (
        type = 'CARRY_FORWARD'
        AND amount >= 0
        AND journal_entry_id IS NULL
        AND counter_custody_id IS NOT NULL
        AND order_id IS NULL
        AND reverses_movement_id IS NULL
      )
      OR (
        type = 'PURCHASE'
        AND amount > 0
        AND journal_entry_id IS NOT NULL
        AND counter_custody_id IS NULL
        AND order_id IS NOT NULL
        AND reverses_movement_id IS NULL
      )
      OR (
        type = 'REVERSAL'
        AND amount > 0
        AND journal_entry_id IS NOT NULL
        AND counter_custody_id IS NULL
        AND reverses_movement_id IS NOT NULL
      )
      OR (
        type IN ('ISSUE', 'RETURN')
        AND amount > 0
        AND journal_entry_id IS NOT NULL
        AND counter_custody_id IS NULL
        AND order_id IS NULL
        AND reverses_movement_id IS NULL
      )
    )
  );

ALTER TABLE order_purchases
  ADD CONSTRAINT order_purchases_amount_chk CHECK (
    currency_code = 'SYP'
    AND (
      (amount = 0 AND custody_movement_id IS NULL)
      OR (amount > 0 AND custody_movement_id IS NOT NULL)
    )
  );

ALTER TABLE customer_collections
  ADD CONSTRAINT customer_collections_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount >= 0
  );

ALTER TABLE daily_settlements
  ADD CONSTRAINT daily_settlements_currency_chk CHECK (currency_code = 'SYP');

ALTER TABLE settlement_adjustments
  ADD CONSTRAINT settlement_adjustments_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount <> 0
  );

ALTER TABLE cash_handovers
  ADD CONSTRAINT cash_handovers_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount > 0
  );

ALTER TABLE journal_entries
  ADD CONSTRAINT journal_entries_shape_chk CHECK (
    currency_code = 'SYP'
    AND (
      (posting_kind = 'REVERSAL' AND reverses_entry_id IS NOT NULL)
      OR (posting_kind <> 'REVERSAL' AND reverses_entry_id IS NULL)
    )
  );

ALTER TABLE journal_lines
  ADD CONSTRAINT journal_lines_amount_chk CHECK (
    currency_code = 'SYP'
    AND debit >= 0
    AND credit >= 0
    AND NOT (debit > 0 AND credit > 0)
    AND (debit > 0 OR credit > 0)
  );

ALTER TABLE business_expenses
  ADD CONSTRAINT business_expenses_amount_chk CHECK (
    currency_code = 'SYP'
    AND amount > 0
  );

ALTER TABLE equipment_assignments
  ADD CONSTRAINT equipment_assignments_return_chk CHECK (
    (
      returned_at IS NULL
      AND returned_by_id IS NULL
      AND return_condition IS NULL
    )
    OR (
      returned_at IS NOT NULL
      AND returned_by_id IS NOT NULL
      AND return_condition IS NOT NULL
    )
  );

CREATE UNIQUE INDEX order_assignments_one_current_idx
  ON order_assignments (order_id)
  WHERE released_at IS NULL;

CREATE UNIQUE INDEX order_purchases_one_recorded_idx
  ON order_purchases (order_id)
  WHERE status = 'RECORDED';

CREATE UNIQUE INDEX customer_collections_one_open_idx
  ON customer_collections (order_id)
  WHERE status <> 'REVERSED';

CREATE UNIQUE INDEX equipment_assignments_one_active_idx
  ON equipment_assignments (item_id)
  WHERE returned_at IS NULL;

CREATE UNIQUE INDEX sessions_one_active_per_device_idx
  ON sessions (device_id)
  WHERE revoked_at IS NULL;

CREATE UNIQUE INDEX password_reset_tokens_one_open_idx
  ON password_reset_tokens (user_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;

CREATE OR REPLACE FUNCTION reject_row_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION '% records are immutable', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER order_financial_snapshots_immutable
  BEFORE UPDATE OR DELETE ON order_financial_snapshots
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER order_status_changes_immutable
  BEFORE UPDATE OR DELETE ON order_status_changes
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER custody_movements_immutable
  BEFORE UPDATE OR DELETE ON custody_movements
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER journal_entries_immutable
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER journal_lines_immutable
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER equipment_events_immutable
  BEFORE UPDATE OR DELETE ON equipment_events
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE TRIGGER audit_events_immutable
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION reject_row_mutation();

CREATE OR REPLACE FUNCTION protect_assignment_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.order_id <> OLD.order_id
    OR NEW.captain_id <> OLD.captain_id
    OR NEW.method <> OLD.method
    OR NEW.assigned_at <> OLD.assigned_at
    OR NEW.assigned_by_id <> OLD.assigned_by_id
    OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
  THEN
    RAISE EXCEPTION 'assignment identity is immutable';
  END IF;

  IF OLD.released_at IS NOT NULL AND (
    NEW.released_at IS DISTINCT FROM OLD.released_at
    OR NEW.released_by_id IS DISTINCT FROM OLD.released_by_id
    OR NEW.release_reason IS DISTINCT FROM OLD.release_reason
  ) THEN
    RAISE EXCEPTION 'released assignment is immutable';
  END IF;

  IF OLD.released_at IS NULL AND NEW.released_at IS NOT NULL AND NEW.released_by_id IS NULL THEN
    RAISE EXCEPTION 'releasing an assignment requires an actor';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER order_assignments_protect_history
  BEFORE UPDATE ON order_assignments
  FOR EACH ROW EXECUTE FUNCTION protect_assignment_history();

CREATE OR REPLACE FUNCTION protect_collection_financial_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.amount <> OLD.amount
    OR NEW.currency_code <> OLD.currency_code
    OR NEW.order_id <> OLD.order_id
    OR NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id
    OR NEW.recorded_by_id <> OLD.recorded_by_id
    OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
    OR NEW.reverses_collection_id IS DISTINCT FROM OLD.reverses_collection_id
  THEN
    RAISE EXCEPTION 'collection financial fields are immutable';
  END IF;

  IF OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'reversed collection is immutable';
  END IF;

  IF OLD.status = 'VERIFIED' AND NEW.status NOT IN ('VERIFIED', 'REVERSED') THEN
    RAISE EXCEPTION 'invalid collection status change';
  END IF;

  IF OLD.status = 'RECORDED' AND NEW.status NOT IN ('RECORDED', 'VERIFIED', 'REVERSED') THEN
    RAISE EXCEPTION 'invalid collection status change';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER customer_collections_protect_amounts
  BEFORE UPDATE ON customer_collections
  FOR EACH ROW EXECUTE FUNCTION protect_collection_financial_fields();

CREATE OR REPLACE FUNCTION assert_journal_entry_balanced()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  target_entry uuid;
  entry_currency text;
  debit_sum numeric;
  credit_sum numeric;
  bad_currency integer;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    target_entry := COALESCE(NEW.id, OLD.id);
  ELSE
    target_entry := COALESCE(NEW.entry_id, OLD.entry_id);
  END IF;

  SELECT currency_code INTO entry_currency
  FROM journal_entries
  WHERE id = target_entry;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO debit_sum, credit_sum
  FROM journal_lines
  WHERE journal_lines.entry_id = target_entry;

  IF debit_sum <> credit_sum OR debit_sum = 0 THEN
    RAISE EXCEPTION 'journal entry % is not balanced for currency %', target_entry, entry_currency;
  END IF;

  SELECT COUNT(*) INTO bad_currency
  FROM journal_lines
  WHERE journal_lines.entry_id = target_entry
    AND journal_lines.currency_code <> entry_currency;

  IF bad_currency > 0 THEN
    RAISE EXCEPTION 'journal entry % mixes currencies', target_entry;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER journal_entries_balanced
  AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

CREATE CONSTRAINT TRIGGER journal_lines_balanced
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

CREATE OR REPLACE FUNCTION assert_source_journal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  expected_source text := TG_ARGV[0];
  row_id uuid;
  entry_id uuid;
  row_currency text;
BEGIN
  row_id := NEW.id;

  IF TG_TABLE_NAME = 'custody_movements' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM custody_movements
    WHERE id = row_id;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    IF entry_id IS NULL THEN
      RETURN NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'customer_collections' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM customer_collections
    WHERE id = row_id;
  ELSIF TG_TABLE_NAME = 'cash_handovers' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM cash_handovers
    WHERE id = row_id;
  ELSIF TG_TABLE_NAME = 'business_expenses' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM business_expenses
    WHERE id = row_id;
  ELSIF TG_TABLE_NAME = 'settlement_adjustments' THEN
    SELECT journal_entry_id, currency_code INTO entry_id, row_currency
    FROM settlement_adjustments
    WHERE id = row_id;
  ELSE
    RAISE EXCEPTION 'journal source check is not defined for %', TG_TABLE_NAME;
  END IF;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF entry_id IS NULL THEN
    RAISE EXCEPTION '% % requires a journal entry', TG_TABLE_NAME, row_id;
  END IF;

  PERFORM 1
  FROM journal_entries
  WHERE id = entry_id
    AND source_type = expected_source
    AND source_id = row_id
    AND currency_code = row_currency;

  IF NOT FOUND THEN
    RAISE EXCEPTION '% % journal link is inconsistent', TG_TABLE_NAME, row_id;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER custody_movements_journal_source
  AFTER INSERT ON custody_movements
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('CUSTODY_MOVEMENT');

CREATE CONSTRAINT TRIGGER customer_collections_journal_source
  AFTER INSERT ON customer_collections
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('CUSTOMER_COLLECTION');

CREATE CONSTRAINT TRIGGER cash_handovers_journal_source
  AFTER INSERT ON cash_handovers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('CASH_HANDOVER');

CREATE CONSTRAINT TRIGGER business_expenses_journal_source
  AFTER INSERT ON business_expenses
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('BUSINESS_EXPENSE');

CREATE CONSTRAINT TRIGGER settlement_adjustments_journal_source
  AFTER INSERT ON settlement_adjustments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_source_journal('SETTLEMENT_ADJUSTMENT');

CREATE OR REPLACE FUNCTION assert_purchase_movement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  purchase order_purchases%ROWTYPE;
  movement custody_movements%ROWTYPE;
BEGIN
  SELECT * INTO purchase FROM order_purchases WHERE id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF purchase.amount = 0 THEN
    IF purchase.custody_movement_id IS NOT NULL THEN
      RAISE EXCEPTION 'zero purchase % cannot move custody', purchase.id;
    END IF;
    RETURN NULL;
  END IF;

  SELECT * INTO movement
  FROM custody_movements
  WHERE id = purchase.custody_movement_id;

  IF NOT FOUND
    OR movement.order_id IS DISTINCT FROM purchase.order_id
    OR movement.amount <> purchase.amount
    OR movement.currency_code <> purchase.currency_code
    OR movement.type NOT IN ('PURCHASE', 'REVERSAL')
  THEN
    RAISE EXCEPTION 'purchase % does not match its custody movement', purchase.id;
  END IF;

  IF purchase.status = 'RECORDED' AND movement.type <> 'PURCHASE' THEN
    RAISE EXCEPTION 'recorded purchase % requires a purchase movement', purchase.id;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER order_purchases_match_movement
  AFTER INSERT OR UPDATE ON order_purchases
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_purchase_movement();

CREATE OR REPLACE FUNCTION assert_order_assignment_state(target_order uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  ord orders%ROWTYPE;
  open_count integer;
  open_captain uuid;
BEGIN
  SELECT * INTO ord FROM orders WHERE id = target_order;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF ord.current_snapshot_id IS NOT NULL THEN
    PERFORM 1
    FROM order_financial_snapshots
    WHERE id = ord.current_snapshot_id
      AND order_id = ord.id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'current snapshot does not belong to order %', ord.id;
    END IF;
  END IF;

  IF ord.status = 'DRAFT' AND ord.current_snapshot_id IS NOT NULL THEN
    RAISE EXCEPTION 'draft order % cannot have a financial snapshot', ord.id;
  END IF;

  IF ord.status NOT IN ('DRAFT', 'CANCELLED') AND ord.current_snapshot_id IS NULL THEN
    RAISE EXCEPTION 'order % requires a financial snapshot', ord.id;
  END IF;

  SELECT COUNT(*) INTO open_count
  FROM order_assignments
  WHERE order_id = ord.id
    AND released_at IS NULL;

  SELECT captain_id INTO open_captain
  FROM order_assignments
  WHERE order_id = ord.id
    AND released_at IS NULL
  LIMIT 1;

  IF ord.status IN ('DRAFT', 'AVAILABLE', 'CANCELLED') THEN
    IF open_count <> 0 OR ord.assigned_captain_id IS NOT NULL THEN
      RAISE EXCEPTION 'order % in % cannot keep a current assignee', ord.id, ord.status;
    END IF;
    RETURN;
  END IF;

  IF open_count <> 1 OR ord.assigned_captain_id IS DISTINCT FROM open_captain THEN
    RAISE EXCEPTION 'order % assignment does not match status %', ord.id, ord.status;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION assignment_state_trigger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  target_order uuid;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    target_order := NEW.id;
    IF target_order IS NULL THEN
      target_order := OLD.id;
    END IF;
  ELSE
    target_order := NEW.order_id;
    IF target_order IS NULL THEN
      target_order := OLD.order_id;
    END IF;
  END IF;

  PERFORM assert_order_assignment_state(target_order);

  IF TG_TABLE_NAME = 'order_assignments' THEN
    IF TG_OP = 'UPDATE' AND OLD.order_id IS DISTINCT FROM NEW.order_id THEN
      PERFORM assert_order_assignment_state(OLD.order_id);
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER orders_assignment_state
  AFTER INSERT OR UPDATE ON orders
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assignment_state_trigger();

CREATE CONSTRAINT TRIGGER order_assignments_state
  AFTER INSERT OR UPDATE OR DELETE ON order_assignments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assignment_state_trigger();
