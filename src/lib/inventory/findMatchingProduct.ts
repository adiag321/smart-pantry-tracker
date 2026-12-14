import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { loadIngredientAliases, canonicalIngredientName } from "./ingredientAliases";
import { backfillCanonicalIngredients } from "./canonicalBackfill";

type Product = Database["public"]["Tables"]["products"]["Row"];

// Looks for an existing product in the same store that already represents
// this item, whether under the exact same name or a near-duplicate one
// (e.g. incoming "Milk" matching an existing "Great Value Whole Milk", via
// the persisted canonical_ingredient column) - callers use this to update
// that row instead of creating a second one for the same real product.
// Compares against the persisted column (populated by backfillCanonicalIngredients
// below and by the write paths that call this) rather than recomputing
// canonicalIngredientName per candidate, so this always agrees with
// matchProducts' canonical-equality branch.
export async function findMatchingProduct(
  supabase: SupabaseClient<Database>,
  name: string,
  store: "Walmart" | "HEB" | "Costco" | "Trader Joe's",
): Promise<Product | null> {
  await backfillCanonicalIngredients(supabase);

  const { data: candidates, error } = await supabase
    .from("products")
    .select("*")
    .eq("store", store);
  if (error) throw new Error(error.message);

  const aliases = await loadIngredientAliases(supabase);
  const normalized = name.trim().toLowerCase();
  const canonical = canonicalIngredientName(name, aliases);

  return (
    candidates.find(
      (p) => p.name.trim().toLowerCase() === normalized || p.canonical_ingredient === canonical,
    ) ?? null
  );
}

// The more specific (longer) of an existing and incoming name - used so a
// product's stored name only ever gets more descriptive over time, never
// less (e.g. a later "Milk" entry won't blow away a stored "Great Value
// Whole Milk").
export function moreSpecificName(existingName: string, incomingName: string): string {
  return incomingName.length > existingName.length ? incomingName : existingName;
}
