import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { substituteReadyMadeBase } from "@/lib/recipes/substituteReadyMadeBase";

// Rewrites a recipe's ingredients/instructions in place, swapping any
// from-scratch base component (pizza dough's flour+yeast+water, puri's
// flour+water, etc.) for a single ready-made store-bought ingredient. This
// permanently changes the stored recipe (unlike the shopping-list routes,
// which only aggregate what's already on `recipe_ingredients`) so every
// future shopping list, "ready to cook" check, etc. picks up the swap with
// no repeated LLM calls.
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = createAdminClient();

  const { data: recipe, error: fetchError } = await supabase
    .from("recipes")
    .select("*, recipe_ingredients(*)")
    .eq("id", id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!recipe) {
    return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  }

  const result = await substituteReadyMadeBase({
    title: recipe.title,
    instructions: recipe.instructions,
    ingredients: recipe.recipe_ingredients.map((i) => ({
      name: i.standardized_name,
      amount: i.required_quantity,
      unit: i.unit,
    })),
  });

  if (!result) {
    return NextResponse.json(
      { error: "Could not reach any LLM provider. Try again in a moment." },
      { status: 502 },
    );
  }

  if (!result.found) {
    return NextResponse.json({ found: false });
  }

  const { error: deleteError } = await supabase
    .from("recipe_ingredients")
    .delete()
    .eq("recipe_id", id);
  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  const { error: insertError } = await supabase.from("recipe_ingredients").insert(
    result.ingredients.map((ing) => ({
      recipe_id: id,
      standardized_name: ing.name,
      required_quantity: ing.amount ?? 1,
      unit: ing.unit ?? "pc",
    })),
  );
  if (insertError) {
    return NextResponse.json({ error: insertError.message }, { status: 500 });
  }

  const { error: updateError } = await supabase
    .from("recipes")
    .update({ instructions: result.instructions })
    .eq("id", id);
  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  const { data: updatedRecipe, error: reloadError } = await supabase
    .from("recipes")
    .select("*, recipe_ingredients(*)")
    .eq("id", id)
    .maybeSingle();
  if (reloadError) {
    return NextResponse.json({ error: reloadError.message }, { status: 500 });
  }

  return NextResponse.json({ found: true, substituteName: result.substituteName, recipe: updatedRecipe });
}
