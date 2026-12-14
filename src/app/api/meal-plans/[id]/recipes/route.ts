import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractFromText } from "@/lib/recipes/extractFromText";
import { ingestRecipeFromUrl } from "@/lib/recipes/ingestFromUrl";
import type { LLMProvider, ParsedRecipe } from "@/lib/recipes/types";
import { cleanIngredientName } from "@/lib/format/ingredientName";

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
          standardized_name: cleanIngredientName(i.name),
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
  const { recipeId, url, dishText, scale } = await request.json();

  if (scale !== undefined && (typeof scale !== "number" || scale <= 0)) {
    return NextResponse.json({ error: "scale must be a positive number" }, { status: 400 });
  }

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
    // Reuse a saved recipe with the same title instead of re-asking the LLM
    // every time the same dish name is typed.
    const { data: existingRecipe } = await supabase
      .from("recipes")
      .select("id")
      .ilike("title", dishText.trim())
      .limit(1)
      .maybeSingle();

    if (existingRecipe) {
      resolvedRecipeId = existingRecipe.id;
    } else {
      const { data: walmartProducts } = await supabase
        .from("products")
        .select("name")
        .eq("store", "Walmart");
      const walmartIngredients = walmartProducts?.map((p) => p.name) ?? [];

      const extracted = await extractFromText(dishText, walmartIngredients);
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
  }

  if (!resolvedRecipeId) {
    return NextResponse.json({ error: "Could not resolve a recipe to attach" }, { status: 500 });
  }

  const { data: mealPlanRecipe, error } = await supabase
    .from("meal_plan_recipes")
    .insert({ meal_plan_id: mealPlanId, recipe_id: resolvedRecipeId, scale: scale ?? 1 })
    .select("*, recipes(*, recipe_ingredients(*))")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "This recipe is already on this week's meal plan." },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ mealPlanRecipe });
}

// Updates a single meal_plan_recipes row's scale (e.g. 2 = double the
// recipe) and/or its shopping-list status after it's already on the plan -
// the shopping-list route reads both when aggregating.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: mealPlanId } = await params;
  const { mealPlanRecipeId, scale, addedToList } = await request.json();

  const scaleValid = typeof scale === "number" && scale > 0;
  if (!mealPlanRecipeId || (!scaleValid && typeof addedToList !== "boolean")) {
    return NextResponse.json(
      { error: "mealPlanRecipeId and a positive scale or addedToList are required" },
      { status: 400 },
    );
  }

  // addedToList flips a dish's shopping-list status by hand: false puts it
  // back to "Not added" so the next Calculate includes it again.
  const update: { scale?: number; added_to_list_at?: string | null } = {};
  if (scaleValid) update.scale = scale;
  if (typeof addedToList === "boolean") {
    update.added_to_list_at = addedToList ? new Date().toISOString() : null;
  }

  const supabase = createAdminClient();
  const { data: mealPlanRecipe, error } = await supabase
    .from("meal_plan_recipes")
    .update(update)
    .eq("id", mealPlanRecipeId)
    .eq("meal_plan_id", mealPlanId)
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

