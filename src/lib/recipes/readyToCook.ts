import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { loadPantrySnapshot, type PantrySnapshot } from "@/lib/inventory/pantrySnapshot";
import { isAlwaysAvailable } from "@/lib/inventory/alwaysAvailable";

type RecipeIngredient = Database["public"]["Tables"]["recipe_ingredients"]["Row"];

export type MissingIngredient = {
  ingredient: string;
  required: number;
  available: number;
  unit: string | null;
};

export type RecipeMatch = {
  recipe: { id: string; title: string };
  missing: MissingIngredient[];
  ingredients: string[];
};

// Reverse-match (PRD section 3H): for each stored recipe, sum available
// quantity_remaining (converted to the recipe's unit) across every matching
// product, same matching/conversion rules the shopping-list routes use. An
// ingredient with no product match at all is still "missing" - it just
// can't report an available quantity. Tap water is never missing.
function missingForRecipe(
  pantry: PantrySnapshot,
  ingredients: RecipeIngredient[],
): MissingIngredient[] {
  const missing: MissingIngredient[] = [];
  for (const ingredient of ingredients) {
    if (isAlwaysAvailable(ingredient.standardized_name)) continue;
    const products = pantry.matchProducts(ingredient.standardized_name);
    const available = pantry.availableQuantity(
      products.map((p) => p.id),
      ingredient.unit,
    );
    if (available >= ingredient.required_quantity) continue;
    missing.push({
      ingredient: ingredient.standardized_name,
      required: ingredient.required_quantity,
      available,
      unit: ingredient.unit,
    });
  }
  return missing;
}

// "Ready to cook" = every ingredient already covered; "almost there" =
// missing only 1-2 ingredients (PRD section 3H's own threshold).
export async function findReadyToCook(
  supabase: SupabaseClient<Database>,
): Promise<{ ready: RecipeMatch[]; almost: RecipeMatch[] }> {
  // Recipes and the pantry snapshot load in parallel; every per-ingredient
  // lookup after that is in memory (was ~3 queries per ingredient).
  const [{ data: recipes, error }, pantry] = await Promise.all([
    supabase.from("recipes").select("id, title, recipe_ingredients(*)").order("title"),
    loadPantrySnapshot(supabase),
  ]);

  if (error) throw new Error(error.message);

  const ready: RecipeMatch[] = [];
  const almost: RecipeMatch[] = [];

  const matches = recipes.map((recipe) => {
    const { recipe_ingredients, id, title } = recipe;
    const missing = missingForRecipe(pantry, recipe_ingredients);
    const ingredients = recipe_ingredients.map((i) => i.standardized_name);
    return { recipe: { id, title }, missing, ingredients };
  });

  for (const match of matches) {
    if (match.missing.length === 0) {
      ready.push(match);
    } else if (match.missing.length <= 2) {
      almost.push(match);
    }
  }

  return { ready, almost };
}
