import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { canonicalIngredientName } from "./ingredientAliases";

type Product = Database["public"]["Tables"]["products"]["Row"];

// Looks for an existing product in the same store that already represents
// this item, whether under the exact same name or a near-duplicate one
// (e.g. incoming "Milk" matching an existing "Great Value Whole Milk", via
// canonicalIngredientName) - callers use this to update that row instead
// of creating a second one for the same real product, keeping the catalog
// free of duplicates going forward rather than only cleaning them up after
// the fact.
export async function findMatchingProduct(
  supabase: SupabaseClient<Database>,
  name: string,
  store: "Walmart" | "HEB",
): Promise<Product | null> {
  const { data: candidates, error } = await supabase
    .from("products")
    .select("*")
    .eq("store", store);
  if (error) throw new Error(error.message);

  const normalized = name.trim().toLowerCase();
  const canonical = canonicalIngredientName(name);

  return (
    candidates.find(
      (p) => p.name.trim().toLowerCase() === normalized || canonicalIngredientName(p.name) === canonical,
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
