-- Server-side, editable alias list for folding near-duplicate ingredient/
-- product names into one canonical group (e.g. "fried onions", "sliced
-- onions" -> "onion"). Replaces the hardcoded CANONICAL_TOKENS list in
-- src/lib/inventory/ingredientAliases.ts so new aliases can be added
-- without a code deploy - same reasoning as custom_categories existing
-- server-side instead of in localStorage.
create table ingredient_aliases (
  token text primary key,
  display_name text,
  created_at timestamptz not null default now()
);

-- display_name is null for tokens where the longest contributing name
-- should win (e.g. "Olive Oil" beats "Oil"); set only for tokens like
-- "onion" where prep-variant names ("Fried Onions") should never be shown
-- in place of the plain grocery name.
insert into ingredient_aliases (token, display_name) values
  ('oil', null),
  ('yogurt', null),
  ('milk', null),
  ('onion', 'Onion');

-- Persists which canonical ingredient each product resolves to, computed
-- at write time (and lazily backfilled for older rows) - lets ingredient
-- <-> product matching become a plain equality lookup instead of a live
-- regex scan over every product name on every shopping-list/cook/
-- ready-to-cook request.
alter table products add column canonical_ingredient text;
