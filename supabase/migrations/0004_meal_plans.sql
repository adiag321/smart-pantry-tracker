-- Phase 8: weekly meal planning (PRD section 3K)
create table meal_plans (
  id uuid primary key default gen_random_uuid(),
  week_start_date date not null,
  created_at timestamptz not null default now()
);

create table meal_plan_recipes (
  id uuid primary key default gen_random_uuid(),
  meal_plan_id uuid not null references meal_plans (id) on delete cascade,
  recipe_id uuid not null references recipes (id) on delete cascade
);
create index meal_plan_recipes_meal_plan_id_idx on meal_plan_recipes (meal_plan_id);
