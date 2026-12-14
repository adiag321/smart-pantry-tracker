import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// "Cook This" records that the dish was made (cook_log, migration 0012) for
// the Recently Cooked / Cooked This Week views. It deliberately does NOT
// deduct ingredients from inventory: stock only changes through explicit
// inventory edits (Inventory page, Scan, receipts), so a tap on Cook can
// never silently drain the pantry. The deduct_inventory_batches() Postgres
// function (migration 0010) is left in place, unused by this route.
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: recipeId } = await context.params;
  const supabase = createAdminClient();

  const { data: recipe, error: recipeError } = await supabase
    .from("recipes")
    .select("id")
    .eq("id", recipeId)
    .maybeSingle();

  if (recipeError) {
    return NextResponse.json({ error: recipeError.message }, { status: 500 });
  }
  if (!recipe) {
    return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  }

  const { data: entry, error: logError } = await supabase
    .from("cook_log")
    .insert({ recipe_id: recipeId })
    .select("cooked_at")
    .single();

  if (logError) {
    return NextResponse.json({ error: logError.message }, { status: 500 });
  }

  return NextResponse.json({ cookedAt: entry.cooked_at });
}
