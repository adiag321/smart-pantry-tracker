-- Schema for a batch of new features (favorites/tags, recipe scaling,
-- low-stock staples, cook history, purchase/spend log, push notifications).
-- Grouped into one migration since they were all requested together.

-- Recipe favorites & free-form tags (e.g. "quick", "vegetarian") -
-- recipes.page filtering/search currently has no way to narrow beyond
-- "This Week / All" + text match.
alter table recipes
  add column is_favorite boolean not null default false,
  add column tags text[] not null default '{}';

-- Per-meal-plan-entry scale factor (e.g. 2 = double the recipe) - applied
-- to recipe_ingredients.required_quantity wherever a plan's ingredients are
-- aggregated (shopping list, cook), so scaling a recipe up/down for a
-- given week doesn't require editing the recipe itself.
alter table meal_plan_recipes
  add column scale numeric not null default 1 check (scale > 0);

-- Low-stock "staple" threshold - a product with min_quantity set is
-- flagged as needed (in its min_quantity_unit) once available stock drops
-- below it, independent of whether any meal plan currently calls for it.
-- Null means "not tracked as a staple" (the common case).
alter table products
  add column min_quantity numeric,
  add column min_quantity_unit text;

-- Cook history - "Cook" (src/app/api/recipes/[id]/cook) deducts inventory
-- but never recorded that it happened; this backs a "Recently Cooked" view.
create table cook_log (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references recipes (id) on delete cascade,
  cooked_at timestamptz not null default now()
);
create index cook_log_recipe_id_idx on cook_log (recipe_id);
create index cook_log_cooked_at_idx on cook_log (cooked_at desc);

-- Purchase log - every POST /api/inventory call ("logging a purchase" per
-- that route's own comment) is a real-world purchase event, but nothing
-- captured the price paid at that moment for later spend tracking.
create table purchase_log (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products (id) on delete cascade,
  quantity numeric not null,
  unit text not null,
  price numeric(10, 2),
  total numeric(10, 2),
  purchased_at timestamptz not null default now()
);
create index purchase_log_product_id_idx on purchase_log (product_id);
create index purchase_log_purchased_at_idx on purchase_log (purchased_at desc);

-- Web Push subscriptions (one row per browser/device that opted in to
-- expiring-item notifications). endpoint is the subscription's unique
-- identity per the Push API spec.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
