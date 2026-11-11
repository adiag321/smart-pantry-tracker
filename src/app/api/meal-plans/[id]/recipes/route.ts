import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractFromText } from "@/lib/recipes/extractFromText";
import { ingestRecipeFromUrl } from "@/lib/recipes/ingestFromUrl";
import type { LLMProvider, ParsedRecipe } from "@/lib/recipes/types";

async function saveFreeTextRecipe(parsed: ParsedRecipe, provider: LLMProvider) {
  const supabase = createAdminClient();

  const { data: recipe, error: recipeError } = await supabase
    .from("recipes")
    .insert({
      title: parsed.title,
      source_url: null,
      instructions: parsed.instructions,
      extraction_method: provider,
    })
    .select()
    .single();

  if (recipeError) throw new Error(recipeError.message);

  if (parsed.ingredients.length > 0) {
    const { error: ingredientsError } = await supabase
      .from("recipe_ingredients")
      .insert(
        parsed.ingredients.map((i) => ({
          recipe_id: recipe.id,
          standardized_name: i.name,
          required_quantity: i.amount ?? 0,
          unit: i.unit ?? "",
        })),
      );
    if (ingredientsError) throw new Error(ingredientsError.message);
  }

  return recipe;
}

// Attaches a recipe to a weekly meal plan (PRD section 3K) via one of
// three entry points - this is the only place recipes get added now, the
// standalone /recipes page is browse-only:
//   - recipeId: an existing saved recipe
//   - url: same structured/LLM/Readability pipeline as the old /recipes
//     paste form, via the shared ingestRecipeFromUrl
//   - dishText: a free-text description, via extractFromText - no
//     structured/Readability fallback, so a 422 here means every
//     configured LLM provider failed or none are configured
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: mealPlanId } = await params;
  const { recipeId, url, dishText } = await request.json();

  if (!recipeId && !url && !dishText) {
    return NextResponse.json(
      { error: "one of recipeId, url, or dishText is required" },
      { status: 400 },
    );
  }

  const supabase = createAdminClient();

  let resolvedRecipeId = recipeId as string | undefined;
  if (!resolvedRecipeId && url) {
    const result = await ingestRecipeFromUrl(supabase, url);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    resolvedRecipeId = result.recipe.id;
  } else if (!resolvedRecipeId && dishText) {
    const extracted = await extractFromText(dishText);
    if (!extracted) {
      return NextResponse.json(
        { error: "Could not extract a recipe from this description" },
        { status: 422 },
      );
    }
    try {
      const recipe = await saveFreeTextRecipe(extracted.recipe, extracted.provider);
      resolvedRecipeId = recipe.id;
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
  }

  if (!resolvedRecipeId) {
    return NextResponse.json({ error: "Could not resolve a recipe to attach" }, { status: 500 });
  }

  const { data: mealPlanRecipe, error } = await supabase
    .from("meal_plan_recipes")
    .insert({ meal_plan_id: mealPlanId, recipe_id: resolvedRecipeId })
    .select("*, recipes(*, recipe_ingredients(*))")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ mealPlanRecipe });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: mealPlanId } = await params;
  const searchParams = request.nextUrl.searchParams;
  let recipeId = searchParams.get("recipeId");
  let mealPlanRecipeId = searchParams.get("mealPlanRecipeId");

  if (!recipeId && !mealPlanRecipeId) {
    try {
      const body = await request.json();
      recipeId = body.recipeId;
      mealPlanRecipeId = body.mealPlanRecipeId;
    } catch {
      // no JSON body
    }
  }

  if (!recipeId && !mealPlanRecipeId) {
    return NextResponse.json(
      { error: "recipeId or mealPlanRecipeId is required" },
      { status: 400 },
    );
  }

  const supabase = createAdminClient();
  let query = supabase.from("meal_plan_recipes").delete().eq("meal_plan_id", mealPlanId);

  if (mealPlanRecipeId) {
    query = query.eq("id", mealPlanRecipeId);
  } else if (recipeId) {
    query = query.eq("recipe_id", recipeId);
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

