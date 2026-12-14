import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

const RECENT_LIMIT = 30;

// Backs the Recipes page's "Recently Cooked" tab - every POST
// .../cook call writes a cook_log row (migration 0012) regardless of
// whether the recipe still exists later, so this joins defensively and
// skips any entry whose recipe was since deleted rather than erroring.
export async function GET() {
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("cook_log")
    .select("id, cooked_at, recipes(id, title)")
    .order("cooked_at", { ascending: false })
    .limit(RECENT_LIMIT);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const entries = data
    .filter((row) => row.recipes !== null)
    .map((row) => ({
      id: row.id,
      cookedAt: row.cooked_at,
      recipeId: row.recipes!.id,
      recipeTitle: row.recipes!.title,
    }));

  return NextResponse.json({ entries });
}
