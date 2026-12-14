import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = createAdminClient();
  const { data: mealPlan, error } = await supabase
    .from("meal_plans")
    .select("*, meal_plan_recipes(*, recipes(*, recipe_ingredients(*)))")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!mealPlan) {
    return NextResponse.json({ error: "Meal plan not found" }, { status: 404 });
  }
  return NextResponse.json({ mealPlan });
}

// Deletes an entire meal-plan week (cascades to its meal_plan_recipes rows
// via the FK - see migration 0004). There was previously no way to remove
// a week at all, which combined with the lack of a duplicate-week guard
// meant an accidental duplicate could never be cleaned up.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = createAdminClient();
  const { error } = await supabase.from("meal_plans").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
