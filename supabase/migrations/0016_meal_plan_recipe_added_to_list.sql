-- Tracks whether each planned dish has been put on a shopping list yet.
-- NULL = "Not added": a newly planned dish. "Calculate Combined Shopping
-- List" stamps every not-added dish in the week with one shared timestamp,
-- and the plan's shopping list then covers only that latest batch, so
-- dishes added later get their own list instead of repeating earlier ones.
alter table meal_plan_recipes
  add column if not exists added_to_list_at timestamptz;
