import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = createAdminClient();
  const { data: recipe, error } = await supabase
    .from("recipes")
    .select("*, recipe_ingredients(*)")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!recipe) {
    return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  }
  return NextResponse.json({ recipe });
}

// Favorites + free-form tags (migration 0012) - the only mutable fields on
// a recipe outside of deletion; title/instructions/ingredients are only
// ever set at extraction time.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await request.json();
  const { is_favorite, tags } = body;

  if (is_favorite !== undefined && typeof is_favorite !== "boolean") {
    return NextResponse.json({ error: "is_favorite must be a boolean" }, { status: 400 });
  }
  if (tags !== undefined && (!Array.isArray(tags) || !tags.every((t) => typeof t === "string"))) {
    return NextResponse.json({ error: "tags must be an array of strings" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const updates: { is_favorite?: boolean; tags?: string[] } = {};
  if (is_favorite !== undefined) updates.is_favorite = is_favorite;
  if (tags !== undefined) {
    const cleaned: string[] = tags
      .map((t: string) => t.trim().toLowerCase())
      .filter((t: string) => t.length > 0);
    updates.tags = [...new Set(cleaned)];
  }

  const { data: recipe, error } = await supabase
    .from("recipes")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ recipe });
}

// meal_plan_recipes.recipe_id cascades on delete (migration 0004), so
// deleting a recipe silently drops it from every meal plan it's on with
// zero warning. Block that by default and require an explicit
// ?force=true once the caller has shown the user what's at stake.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const force = new URL(request.url).searchParams.get("force") === "true";
  const supabase = createAdminClient();

  if (!force) {
    const { count, error: countError } = await supabase
      .from("meal_plan_recipes")
      .select("id", { count: "exact", head: true })
      .eq("recipe_id", id);
    if (countError) {
      return NextResponse.json({ error: countError.message }, { status: 500 });
    }
    if ((count ?? 0) > 0) {
      return NextResponse.json(
        {
          error: `This recipe is on ${count} meal plan${count === 1 ? "" : "s"}. Deleting it will remove it from ${count === 1 ? "that plan" : "those plans"} too.`,
          mealPlanCount: count,
        },
        { status: 409 },
      );
    }
  }

  const { error } = await supabase.from("recipes").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
