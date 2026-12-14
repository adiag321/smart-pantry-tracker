-- Closes two duplicate-creation gaps found during a full-app audit: neither
-- had a DB-level guard, only (missing) app-layer checks, so a double-click
-- or two tabs could create the duplicate before either request saw the
-- other's write. Since those gaps were live, this de-dupes any rows that
-- already exist before adding the constraints, so the ALTER TABLE below
-- doesn't fail against real data.

-- Collapse any existing duplicate (plan, recipe) pairs down to one row
-- each, keeping the earliest, before meal_plan_recipes gets its unique
-- constraint.
delete from meal_plan_recipes a
  using meal_plan_recipes b
  where a.meal_plan_id = b.meal_plan_id
    and a.recipe_id = b.recipe_id
    and a.id > b.id;

-- Collapse any existing duplicate weeks down to one plan per
-- week_start_date, keeping the earliest-created plan and re-pointing the
-- later duplicate's recipes onto it first (so no recipe gets silently
-- dropped), then deleting the now-empty duplicate plan(s).
do $$
declare
  dup record;
  keeper_id uuid;
begin
  for dup in
    select week_start_date
    from meal_plans
    group by week_start_date
    having count(*) > 1
  loop
    select id into keeper_id
    from meal_plans
    where week_start_date = dup.week_start_date
    order by created_at asc
    limit 1;

    update meal_plan_recipes
    set meal_plan_id = keeper_id
    where meal_plan_id in (
      select id from meal_plans
      where week_start_date = dup.week_start_date and id <> keeper_id
    )
    -- Skip any recipe that's already on the keeper plan (would otherwise
    -- collide with the (meal_plan_id, recipe_id) constraint added below).
    and recipe_id not in (
      select recipe_id from meal_plan_recipes where meal_plan_id = keeper_id
    );

    delete from meal_plans
    where week_start_date = dup.week_start_date and id <> keeper_id;
  end loop;
end $$;

-- One meal plan per week - a double-click (or two tabs) on "+ New week"
-- with the same date previously created two independent plans for that
-- week, each with its own recipe list and shopping list.
alter table meal_plans
  add constraint meal_plans_week_start_date_key unique (week_start_date);

-- One row per (plan, recipe) - double-adding the same saved recipe to a
-- plan (e.g. double-clicking "Add to Plan") previously created two
-- meal_plan_recipes rows, which doubled that recipe's ingredients when the
-- shopping list aggregated quantities across the plan.
alter table meal_plan_recipes
  add constraint meal_plan_recipes_plan_recipe_key unique (meal_plan_id, recipe_id);

-- Collapse any existing duplicate source_url recipes down to one, keeping
-- the earliest-created and re-pointing its meal plan attachments onto that
-- keeper first (dropping instead of re-pointing if the keeper is already
-- on that plan, to avoid colliding with the constraint added above), then
-- deleting the duplicate's own ingredients and the duplicate row itself.
do $$
declare
  dup record;
  keeper_id uuid;
begin
  for dup in
    select source_url
    from recipes
    where source_url is not null
    group by source_url
    having count(*) > 1
  loop
    select id into keeper_id
    from recipes
    where source_url = dup.source_url
    order by created_at asc
    limit 1;

    update meal_plan_recipes
    set recipe_id = keeper_id
    where recipe_id in (
      select id from recipes where source_url = dup.source_url and id <> keeper_id
    )
    and meal_plan_id not in (
      select meal_plan_id from meal_plan_recipes where recipe_id = keeper_id
    );

    delete from recipe_ingredients
    where recipe_id in (
      select id from recipes where source_url = dup.source_url and id <> keeper_id
    );

    delete from recipes
    where source_url = dup.source_url and id <> keeper_id;
  end loop;
end $$;

-- One recipe per source URL - two concurrent requests to ingest the same
-- URL (double-click "Add to Plan", two tabs) previously both saw "not
-- found yet" and both inserted, creating two recipe rows for the same
-- page. A plain unique constraint can't be used since free-text recipes
-- always have source_url = null and must be allowed to repeat, so this is
-- a partial index instead.
create unique index recipes_source_url_key on recipes (source_url) where source_url is not null;
