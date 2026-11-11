import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchProducts, type Product } from "@/lib/inventory/matchProducts";
import { getAvailableQuantity } from "@/lib/inventory/availability";
import { canonicalIngredientName } from "@/lib/inventory/ingredientAliases";
import { toTitleCase } from "@/lib/format/titleCase";

const COMMON_CATEGORY = "Common to multiple dishes";

type ShoppingListItem = {
  ingredient: string;
  neededQuantity: number;
  unit: string | null;
  store: "Walmart" | "HEB" | null;
  aisle: string | null;
  price: number | null;
  category: string;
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

  const { data: mealPlanRecipes, error: mealPlanError } = await supabase
    .from("meal_plan_recipes")
    .select("recipe_id, recipes(title)")
    .eq("meal_plan_id", mealPlanId);

  if (mealPlanError) {
    return NextResponse.json({ error: mealPlanError.message }, { status: 500 });
  }
  if (!mealPlanRecipes) {
    return NextResponse.json({ error: "Meal plan not found" }, { status: 404 });
  }

  const recipeTitles = new Map(
    mealPlanRecipes.map((r) => [r.recipe_id, r.recipes?.title ?? "Untitled recipe"]),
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

  const aggregated = new Map<
    string,
    { name: string; unit: string; quantity: number; recipeTitles: Set<string> }
  >();
  for (const ingredient of ingredients) {
    const formattedName = toTitleCase(ingredient.standardized_name);
    const canonical = canonicalIngredientName(formattedName);
    const key = `${canonical}||${ingredient.unit}`;
    const title = recipeTitles.get(ingredient.recipe_id) ?? "Untitled recipe";
    const existing = aggregated.get(key);
    if (existing) {
      existing.quantity += ingredient.required_quantity;
      existing.recipeTitles.add(title);
      if (formattedName.length > existing.name.length) {
        existing.name = formattedName;
      }
    } else {
      aggregated.set(key, {
        name: formattedName,
        unit: ingredient.unit,
        quantity: ingredient.required_quantity,
        recipeTitles: new Set([title]),
      });
    }
  }

  const items: ShoppingListItem[] = [];

  for (const { name, unit, quantity, recipeTitles: titles } of aggregated.values()) {
    const formattedIngredient = toTitleCase(name);
    const products = await matchProducts(supabase, formattedIngredient);
    const available = await getAvailableQuantity(supabase, products.map((p) => p.id), unit);

    const shortfall = quantity - available;
    if (shortfall <= 0) continue;

    const chosen = pickCheapest(products);
    items.push({
      ingredient: formattedIngredient,
      neededQuantity: shortfall,
      unit: unit || null,
      store: chosen?.store ?? null,
      aisle: chosen?.aisle ?? null,
      price: chosen?.price ?? null,
      category: titles.size > 1 ? COMMON_CATEGORY : [...titles][0],
    });
  }

  const grouped = Object.groupBy(items, (item) => item.category);
  for (const categoryItems of Object.values(grouped)) {
    categoryItems?.sort((a, b) => (a.aisle ?? "").localeCompare(b.aisle ?? ""));
  }

  const orderedGrouped: Record<string, ShoppingListItem[]> = {};
  if (grouped[COMMON_CATEGORY]) orderedGrouped[COMMON_CATEGORY] = grouped[COMMON_CATEGORY];
  for (const [category, categoryItems] of Object.entries(grouped).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (category === COMMON_CATEGORY) continue;
    orderedGrouped[category] = categoryItems ?? [];
  }

  return NextResponse.json({ groupedByDish: orderedGrouped });
}
