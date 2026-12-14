import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Weekly meal planning (PRD section 3K): a plan is just a dated container
// that recipes get attached to via meal_plan_recipes - see
// /api/meal-plans/[id]/recipes for how recipes are added.
export async function GET() {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("meal_plans")
    .select("*, meal_plan_recipes(*, recipes(*, recipe_ingredients(*)))")
    .order("week_start_date", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ mealPlans: data });
}

export async function POST(request: NextRequest) {
  const { weekStartDate } = await request.json();
  if (!weekStartDate || typeof weekStartDate !== "string") {
    return NextResponse.json(
      { error: "weekStartDate is required" },
      { status: 400 },
    );
  }

  const supabase = createAdminClient();
  const { data: mealPlan, error } = await supabase
    .from("meal_plans")
    .insert({ week_start_date: weekStartDate })
    .select()
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "A meal plan for this week already exists." },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ mealPlan });
}
