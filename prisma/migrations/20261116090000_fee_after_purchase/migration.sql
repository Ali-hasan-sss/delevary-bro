-- The delivery fee is priced after the purchases are finished, so the
-- early statuses may exist before a financial snapshot.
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

  IF ord.status IN ('DELIVERED', 'COMPLETED') AND ord.current_snapshot_id IS NULL THEN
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
