-- Widen products.store beyond Walmart/HEB (added via unnamed check
-- constraint in 0001_init_schema.sql, so look it up by column rather than
-- assuming the default-generated name).
do $$
declare
  constraint_name text;
begin
  select con.conname into constraint_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  where rel.relname = 'products'
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) ilike '%store%';

  if constraint_name is not null then
    execute format('alter table products drop constraint %I', constraint_name);
  end if;
end $$;

alter table products
  add constraint products_store_check
  check (store in ('Walmart', 'HEB', 'Costco', 'Trader Joe''s'));
