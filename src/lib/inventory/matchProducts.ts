import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { cleanIngredientName } from "@/lib/format/ingredientName";
import { loadIngredientAliases, canonicalIngredientName } from "./ingredientAliases";
import { backfillCanonicalIngredients } from "./canonicalBackfill";

export type Product = Database["public"]["Tables"]["products"]["Row"];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Single source of truth for "which products does this ingredient name
// refer to" - Products, Inventory, and Shopping Trip all resolve "same
// ingredient" through this one function (also used, via
// findMatchingProduct, for product-to-product dedup on write).
//
// Two matching strategies, unioned:
//   1. Word-boundary substring match on the product's raw name (e.g.
//      ingredient "flour" matches product "Great Value All Purpose
//      Flour") - the original approach, now plural-tolerant ("onion"
//      matches "Onions") since it previously wasn't, which is what let
//      "Fried Onions" slip past as an unmatched duplicate line.
//   2. Equality against the persisted `canonical_ingredient` column (see
//      migration 0009 + src/lib/inventory/ingredientAliases.ts) - catches
//      aliased near-duplicates substring matching can't, like ingredient
//      "olive oil" matching a product just named "Oil".
// Results are merged and deduplicated by id rather than picking one
// strategy, since each catches cases the other misses.
export async function matchProducts(
  supabase: SupabaseClient<Database>,
  ingredientName: string,
): Promise<Product[]> {
  await backfillCanonicalIngredients(supabase);

  const cleaned = cleanIngredientName(ingredientName);
  const pattern = `\\y${escapeRegex(cleaned)}s?\\y`;

  const [{ data: nameMatches, error: nameError }, aliases] = await Promise.all([
    supabase.from("products").select("*").filter("name", "imatch", pattern),
    loadIngredientAliases(supabase),
  ]);
  if (nameError) throw new Error(nameError.message);

  const canonical = canonicalIngredientName(cleaned, aliases);
  const { data: canonicalMatches, error: canonicalError } = await supabase
    .from("products")
    .select("*")
    .eq("canonical_ingredient", canonical);
  if (canonicalError) throw new Error(canonicalError.message);

  const byId = new Map<string, Product>();
  for (const p of [...nameMatches, ...canonicalMatches]) byId.set(p.id, p);
  return [...byId.values()];
}
