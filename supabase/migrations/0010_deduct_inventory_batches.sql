-- deduct_inventory_fifo (migration 0002) takes one amount/unit for an
-- entire product and subtracts it as a raw number from each batch's
-- quantity_remaining in purchase-date order. That's wrong when a product's
-- batches were logged in different units (e.g. one batch in "g", another
-- in "kg") - the same numeric amount means something different in each
-- batch's unit, but the function has no unit awareness at all.
--
-- This function instead takes a caller-computed list of
-- {batch_id, amount} pairs - the app (src/app/api/recipes/[id]/cook/route.ts)
-- already knows each batch's own unit and does the FIFO ordering + per-batch
-- unit conversion before calling this, so by the time it gets here `amount`
-- is already expressed in that specific batch's unit. Still runs as a
-- single function invocation with row locks (`for update`) so concurrent
-- cook requests can't double-deduct the same batch between the app's read
-- and this write.
create or replace function deduct_inventory_batches(
  p_deductions jsonb
) returns void as $$
declare
  item jsonb;
  v_batch_id uuid;
  v_amount numeric;
  v_remaining numeric;
begin
  for item in select * from jsonb_array_elements(p_deductions)
  loop
    v_batch_id := (item->>'batch_id')::uuid;
    v_amount := (item->>'amount')::numeric;

    if v_amount <= 0 then
      raise exception 'Deduction amount must be positive for batch %', v_batch_id;
    end if;

    select quantity_remaining into v_remaining
    from inventory_batches
    where batch_id = v_batch_id
    for update;

    if v_remaining is null then
      raise exception 'Batch % not found', v_batch_id;
    end if;
    if v_remaining < v_amount then
      raise exception 'Insufficient inventory in batch %: has %, need %', v_batch_id, v_remaining, v_amount;
    end if;

    update inventory_batches
    set quantity_remaining = quantity_remaining - v_amount
    where batch_id = v_batch_id;
  end loop;
end;
$$ language plpgsql;
