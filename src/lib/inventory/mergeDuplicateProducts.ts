import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { loadIngredientAliases, canonicalIngredientName } from "./ingredientAliases";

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
//
// Also keeps every surviving row's `canonical_ingredient` column in sync
// with its current name - this already recomputes the canonical token for
// every product to group them, so persisting it here means every /api/
// products read (which calls this) backfills the column for free, not
// just newly-written rows.
export async function mergeDuplicateProducts(
  supabase: SupabaseClient<Database>,
): Promise<MergeSummary[]> {
  const { data: products, error } = await supabase.from("products").select("*");
  if (error) throw new Error(error.message);

  const aliases = await loadIngredientAliases(supabase);

  const groups = new Map<string, Product[]>();
  for (const product of products) {
    const canonical = canonicalIngredientName(product.name, aliases);
    const key = `${product.store}||${canonical}`;
    const group = groups.get(key);
    if (group) group.push(product);
    else groups.set(key, [product]);
  }

  // Every group's winner/loser set is disjoint (groups partition the full
  // product list), so each group's reads/writes are independent of every
  // other's - running them concurrently instead of one group at a time
  // avoids serializing this across the whole catalog on every page load.
  const summaries = await Promise.all(
    [...groups].map(async ([key, group]) => {
      const canonical = key.slice(key.indexOf("||") + 2);
      const sorted = [...group].sort(
        (a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name),
      );
      const [winner, ...losers] = sorted;

      if (winner.canonical_ingredient !== canonical) {
        const { error: updateError } = await supabase
          .from("products")
          .update({ canonical_ingredient: canonical })
          .eq("id", winner.id);
        if (updateError) throw new Error(updateError.message);
      }

      if (losers.length === 0) return null;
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

      return { winnerName: winner.name, absorbedNames: losers.map((p) => p.name) };
    }),
  );

  return summaries.filter((s): s is MergeSummary => s !== null);
}
