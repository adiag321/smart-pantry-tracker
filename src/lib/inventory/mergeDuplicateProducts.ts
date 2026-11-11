import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { canonicalIngredientName } from "./ingredientAliases";

type Product = Database["public"]["Tables"]["products"]["Row"];

export type MergeSummary = { winnerName: string; absorbedNames: string[] };

// Collapses products that are the same real-world item under different
// names (e.g. "Milk" and "Great Value Whole Milk", both Walmart) into one
// row - grouped by (store, canonicalIngredientName(name)), same mechanism
// used to merge near-duplicate recipe ingredients. The most specific
// (longest) name in each group wins and keeps its price/aisle/barcode;
// the others' inventory_batches and price_history rows get re-pointed to
// the winner before being deleted, so purchase/price history isn't lost -
// only the redundant product row is.
export async function mergeDuplicateProducts(
  supabase: SupabaseClient<Database>,
): Promise<MergeSummary[]> {
  const { data: products, error } = await supabase.from("products").select("*");
  if (error) throw new Error(error.message);

  const groups = new Map<string, Product[]>();
  for (const product of products) {
    const key = `${product.store}||${canonicalIngredientName(product.name)}`;
    const group = groups.get(key);
    if (group) group.push(product);
    else groups.set(key, [product]);
  }

  const summaries: MergeSummary[] = [];

  for (const group of groups.values()) {
    if (group.length < 2) continue;

    const sorted = [...group].sort(
      (a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name),
    );
    const [winner, ...losers] = sorted;
    const loserIds = losers.map((p) => p.id);

    const { error: batchError } = await supabase
      .from("inventory_batches")
      .update({ product_id: winner.id })
      .in("product_id", loserIds);
    if (batchError) throw new Error(batchError.message);

    const { error: historyError } = await supabase
      .from("price_history")
      .update({ product_id: winner.id })
      .in("product_id", loserIds);
    if (historyError) throw new Error(historyError.message);

    const { error: deleteError } = await supabase.from("products").delete().in("id", loserIds);
    if (deleteError) throw new Error(deleteError.message);

    summaries.push({ winnerName: winner.name, absorbedNames: losers.map((p) => p.name) });
  }

  return summaries;
}
