import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Copies a meal plan's recipes (including each one's scale) onto a new
// plan one week later - "repeat last week" for recurring meal rotations,
// which previously required re-adding every recipe by hand. Relies on the
// same meal_plans_week_start_date_key / meal_plan_recipes_plan_recipe_key
// constraints (migration 0011) other write paths already handle, so a
// week that already exists surfaces the same friendly 409 instead of a
// raw DB error.
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: sourcePlanId } = await params;
  const supabase = createAdminClient();

  const { data: sourcePlan, error: sourceError } = await supabase
    .from("meal_plans")
    .select("week_start_date, meal_plan_recipes(recipe_id, scale)")
    .eq("id", sourcePlanId)
    .maybeSingle();

  if (sourceError) {
    return NextResponse.json({ error: sourceError.message }, { status: 500 });
  }
  if (!sourcePlan) {
    return NextResponse.json({ error: "Meal plan not found" }, { status: 404 });
  }

  const nextWeekDate = new Date(`${sourcePlan.week_start_date}T00:00:00`);
  nextWeekDate.setDate(nextWeekDate.getDate() + 7);
  const nextWeekStartDate = nextWeekDate.toISOString().slice(0, 10);

  const { data: newPlan, error: insertPlanError } = await supabase
    .from("meal_plans")
    .insert({ week_start_date: nextWeekStartDate })
    .select()
    .single();

  if (insertPlanError) {
    if (insertPlanError.code === "23505") {
      return NextResponse.json(
        { error: "A meal plan for next week already exists." },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: insertPlanError.message }, { status: 500 });
  }

  if (sourcePlan.meal_plan_recipes.length > 0) {
    const { error: insertRecipesError } = await supabase.from("meal_plan_recipes").insert(
      sourcePlan.meal_plan_recipes.map((mpr) => ({
        meal_plan_id: newPlan.id,
        recipe_id: mpr.recipe_id,
        scale: mpr.scale,
      })),
    );
    if (insertRecipesError) {
      return NextResponse.json({ error: insertRecipesError.message }, { status: 500 });
    }
  }

  return NextResponse.json({ mealPlan: newPlan });
}
