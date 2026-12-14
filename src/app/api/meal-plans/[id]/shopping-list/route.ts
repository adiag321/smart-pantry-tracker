import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Product } from "@/lib/inventory/matchProducts";
import { loadPantrySnapshot } from "@/lib/inventory/pantrySnapshot";
import { isAlwaysAvailable } from "@/lib/inventory/alwaysAvailable";
import {
  loadIngredientAliases,
  canonicalIngredientName,
  canonicalDisplayName,
} from "@/lib/inventory/ingredientAliases";
import { toTitleCase } from "@/lib/format/titleCase";

const COMMON_CATEGORY = "Common to multiple dishes";
// Postgres "undefined_column": meal_plan_recipes.added_to_list_at is missing.
const UNDEFINED_COLUMN = "42703";

type ShoppingListItem = {
  ingredient: string;
  neededQuantity: number;
  unit: string | null;
  store: "Walmart" | "HEB" | "Costco" | "Trader Joe's" | null;
  aisle: string | null;
  price: number | null;
  category: string;
  totalRequired?: number;
  availableInInventory?: number;
  inInventory: boolean;
  inCatalog: boolean;
};

function pickCheapest(products: Product[]): Product | null {
  const priced = products.filter((p) => p.price !== null);
  if (priced.length === 0) return products[0] ?? null;
  return priced.reduce((cheapest, p) => (p.price! < cheapest.price! ? p : cheapest));
}

// Builds the shortfall shopping list for an entire weekly meal plan (PRD
// section 3K), summing required_quantity across every recipe attached to
// the plan before computing shortfall - unlike the per-recipe route this
// generalizes, which only ever looks at one recipe's ingredients.
//
// Summing is keyed on (canonical ingredient name, unit) rather than
// converting across units at this stage: two recipes calling for "flour"
// in "cup" combine into one line, but "flour" in "cup" from one recipe and
// "gram" from another stay separate lines, each independently checked
// against pantry availability in its own unit via getAvailableQuantity -
// the same conservative don't-guess posture that function already takes
// with inventory batches. The canonical name (via canonicalIngredientName)
// also folds near-duplicates like "olive oil"/"oil" or "thick
// yogurt"/"yogurt" into one line rather than listing both separately; the
// longest contributing name is kept as the display label since it's the
// most specific/informative one.
//
// Items are grouped by which dish(es) need them rather than by store: an
// ingredient only one recipe calls for is filed under that recipe's title;
// one two or more recipes share gets filed under a single "Common to
// multiple dishes" category instead of repeating it under each dish.
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: mealPlanId } = await context.params;
  const supabase = createAdminClient();

  let { data: allPlanRecipes, error: mealPlanError } = await supabase
    .from("meal_plan_recipes")
    .select("recipe_id, scale, added_to_list_at, recipes(title)")
    .eq("meal_plan_id", mealPlanId);
  if (mealPlanError?.code === UNDEFINED_COLUMN) {
    // Migration 0016 not applied yet: behave as before (every dish counts).
    const fallback = await supabase
      .from("meal_plan_recipes")
      .select("recipe_id, scale, recipes(title)")
      .eq("meal_plan_id", mealPlanId);
    allPlanRecipes = fallback.data?.map((r) => ({ ...r, added_to_list_at: null })) ?? null;
    mealPlanError = fallback.error;
  }

  if (mealPlanError) {
    return NextResponse.json({ error: mealPlanError.message }, { status: 500 });
  }
  if (!allPlanRecipes) {
    return NextResponse.json({ error: "Meal plan not found" }, { status: 404 });
  }

  // Only the latest batch put on a list (see POST below) counts, so dishes
  // added later aren't mixed with ones already shopped for. A week where
  // nothing has been added yet falls back to every dish on it.
  const latestBatch = allPlanRecipes.reduce<string | null>(
    (latest, r) =>
      r.added_to_list_at && (!latest || r.added_to_list_at > latest) ? r.added_to_list_at : latest,
    null,
  );
  const mealPlanRecipes = latestBatch
    ? allPlanRecipes.filter((r) => r.added_to_list_at === latestBatch)
    : allPlanRecipes;

  const recipeTitles = new Map(
    mealPlanRecipes.map((r) => [r.recipe_id, r.recipes?.title ?? "Untitled recipe"]),
  );
  // meal_plan_recipes_plan_recipe_key (migration 0011) guarantees a recipe
  // appears at most once per plan, so this is an unambiguous 1:1 lookup.
  const recipeScales = new Map(mealPlanRecipes.map((r) => [r.recipe_id, r.scale]));
  const titleToRecipeId = new Map(
    [...recipeTitles.entries()].map(([recipeId, title]) => [title, recipeId]),
  );
  const recipeIds = [...recipeTitles.keys()];
  if (recipeIds.length === 0) {
    return NextResponse.json({ groupedByDish: {} });
  }

  const { data: ingredients, error: ingredientsError } = await supabase
    .from("recipe_ingredients")
    .select("*")
    .in("recipe_id", recipeIds);

  if (ingredientsError) {
    return NextResponse.json({ error: ingredientsError.message }, { status: 500 });
  }

  const [aliases, pantry] = await Promise.all([
    loadIngredientAliases(supabase),
    loadPantrySnapshot(supabase),
  ]);

  const aggregated = new Map<
    string,
    { name: string; unit: string; quantity: number; recipeTitles: Set<string> }
  >();
  for (const ingredient of ingredients) {
    // Tap water is never bought, so it isn't a shopping-list line at all.
    if (isAlwaysAvailable(ingredient.standardized_name)) continue;
    const formattedName = toTitleCase(ingredient.standardized_name);
    const canonical = canonicalIngredientName(formattedName, aliases);
    const key = `${canonical}||${ingredient.unit}`;
    const title = recipeTitles.get(ingredient.recipe_id) ?? "Untitled recipe";
    const scale = recipeScales.get(ingredient.recipe_id) ?? 1;
    const scaledQuantity = ingredient.required_quantity * scale;
    const override = canonicalDisplayName(canonical, aliases);
    const existing = aggregated.get(key);
    if (existing) {
      existing.quantity += scaledQuantity;
      existing.recipeTitles.add(title);
      if (override) {
        existing.name = override;
      } else if (formattedName.length > existing.name.length) {
        existing.name = formattedName;
      }
    } else {
      aggregated.set(key, {
        name: override ?? formattedName,
        unit: ingredient.unit,
        quantity: scaledQuantity,
        recipeTitles: new Set([title]),
      });
    }
  }

  let totalMealPlanIngredients = 0;
  let inStockMealPlanIngredients = 0;

  // Matching + availability resolve in memory against one pantry snapshot
  // (products, in-stock batches, aliases loaded once) instead of ~3
  // queries per ingredient.
  const items: ShoppingListItem[] = [...aggregated.values()].map(
    ({ name, unit, quantity, recipeTitles: titles }) => {
      const formattedIngredient = toTitleCase(name);
      const products = pantry.matchProducts(formattedIngredient);
      const available = pantry.availableQuantity(products.map((p) => p.id), unit);

      const isPresentInInventory = available >= quantity;
      const shortfall = Math.max(0, quantity - available);
      const chosen = pickCheapest(products);

      return {
        ingredient: formattedIngredient,
        neededQuantity: shortfall,
        unit: unit || null,
        store: chosen?.store ?? null,
        aisle: chosen?.aisle ?? null,
        price: chosen?.price ?? null,
        category: titles.size > 1 ? COMMON_CATEGORY : [...titles][0],
        totalRequired: quantity,
        availableInInventory: available,
        inInventory: isPresentInInventory,
        inCatalog: products.length > 0,
      };
    },
  );

  totalMealPlanIngredients = items.length;
  inStockMealPlanIngredients = items.filter((i) => i.inInventory).length;

  const grouped = Object.groupBy(items, (item) => item.category);
  for (const categoryItems of Object.values(grouped)) {
    categoryItems?.sort((a, b) => {
      // Put items still needed first, then items already in inventory
      if (a.inInventory !== b.inInventory) {
        return a.inInventory ? 1 : -1;
      }
      return (a.aisle ?? "").localeCompare(b.aisle ?? "");
    });
  }

  const orderedGrouped: Record<string, ShoppingListItem[]> = {};
  if (grouped[COMMON_CATEGORY]) orderedGrouped[COMMON_CATEGORY] = grouped[COMMON_CATEGORY];
  for (const [category, categoryItems] of Object.entries(grouped).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (category === COMMON_CATEGORY) continue;
    orderedGrouped[category] = categoryItems ?? [];
  }

  const neededToBuyCount = items.filter((i) => !i.inInventory).length;

  // Lets the client deep-link each dish section to its recipe; ambiguous
  // for COMMON_CATEGORY since it spans 2+ recipes, so no link is offered there.
  const groupRecipeIds: Record<string, string | null> = {};
  for (const category of Object.keys(orderedGrouped)) {
    groupRecipeIds[category] =
      category === COMMON_CATEGORY ? null : titleToRecipeId.get(category) ?? null;
  }

  return NextResponse.json({
    groupedByDish: orderedGrouped,
    groupRecipeIds,
    meta: {
      totalRequiredIngredients: totalMealPlanIngredients,
      alreadyInInventory: inStockMealPlanIngredients,
      neededToBuy: neededToBuyCount,
    },
  });
}

// "Calculate Combined Shopping List": marks every dish on the week that's
// still "Not added" as added, all with the same timestamp, so GET above
// then builds the list from just that batch. Returns how many were marked.
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: mealPlanId } = await context.params;
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("meal_plan_recipes")
    .update({ added_to_list_at: new Date().toISOString() })
    .eq("meal_plan_id", mealPlanId)
    .is("added_to_list_at", null)
    .select("id");

  if (error) {
    const message =
      error.code === UNDEFINED_COLUMN
        ? "Database update needed: run supabase/migrations/0016_meal_plan_recipe_added_to_list.sql in the Supabase SQL Editor."
        : error.message;
    return NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json({ added: data.length });
}
