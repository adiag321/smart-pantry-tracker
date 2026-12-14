import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { cleanIngredientName } from "@/lib/format/ingredientName";
import { convertQuantity } from "@/lib/units/convert";
import { loadIngredientAliases, canonicalIngredientName } from "./ingredientAliases";
import { backfillCanonicalIngredients } from "./canonicalBackfill";
import type { Product } from "./matchProducts";

type StockBatch = { product_id: string; quantity_remaining: number; unit: string | null };

export type PantrySnapshot = {
  /** Same result as matchProducts(), resolved in memory. */
  matchProducts(ingredientName: string): Product[];
  /** Same result as getAvailableQuantity(), resolved in memory. */
  availableQuantity(productIds: string[], targetUnit: string | null): number;
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Per-request cache, keyed on the Supabase client like the alias/backfill
// caches - createAdminClient() is called once per request, so a snapshot
// never outlives the request that loaded it.
const snapshotCache = new WeakMap<SupabaseClient<Database>, Promise<PantrySnapshot>>();

// Read-only routes that resolve many ingredients at once (ready-to-cook,
// shopping lists) used to run matchProducts + getAvailableQuantity per
// ingredient - ~3 queries each, so ready-to-cook over 9 recipes was ~300
// round trips. This loads the whole (small, single-user) products table,
// every in-stock batch and the alias list in 3 queries, then answers each
// lookup in memory with matchProducts' exact rules:
//   1. whole-word, plural-tolerant, case-insensitive match on the product
//      name (Postgres `\yname s?\y` via imatch), and
//   2. equality on the persisted canonical_ingredient,
// unioned and de-duplicated by id. Write paths that create products
// mid-request (receipt matching) keep using matchProducts directly.
export function loadPantrySnapshot(supabase: SupabaseClient<Database>): Promise<PantrySnapshot> {
  const cached = snapshotCache.get(supabase);
  if (cached) return cached;

  const promise = (async (): Promise<PantrySnapshot> => {
    await backfillCanonicalIngredients(supabase);

    const [productsResult, batchesResult, aliases] = await Promise.all([
      supabase.from("products").select("*"),
      supabase
        .from("inventory_batches")
        .select("product_id, quantity_remaining, unit")
        .gt("quantity_remaining", 0),
      loadIngredientAliases(supabase),
    ]);
    if (productsResult.error) throw new Error(productsResult.error.message);
    if (batchesResult.error) throw new Error(batchesResult.error.message);

    const products: Product[] = productsResult.data;
    const batchesByProduct = new Map<string, StockBatch[]>();
    for (const batch of batchesResult.data as StockBatch[]) {
      const list = batchesByProduct.get(batch.product_id);
      if (list) list.push(batch);
      else batchesByProduct.set(batch.product_id, [batch]);
    }

    const matchCache = new Map<string, Product[]>();

    return {
      matchProducts(ingredientName) {
        const cleaned = cleanIngredientName(ingredientName);
        const hit = matchCache.get(cleaned);
        if (hit) return hit;

        // Unicode-aware word boundaries, matching Postgres' \y (letters,
        // digits and underscore are word characters) rather than JS's
        // ASCII-only \b, so "jalapeño"-style names behave the same.
        const wordMatch = new RegExp(
          `(?<![\\p{L}\\p{N}_])${escapeRegex(cleaned)}s?(?![\\p{L}\\p{N}_])`,
          "iu",
        );
        const canonical = canonicalIngredientName(cleaned, aliases);
        const matches = products.filter(
          (p) => wordMatch.test(p.name) || p.canonical_ingredient === canonical,
        );
        matchCache.set(cleaned, matches);
        return matches;
      },

      availableQuantity(productIds, targetUnit) {
        let total = 0;
        for (const id of productIds) {
          for (const batch of batchesByProduct.get(id) ?? []) {
            total += convertQuantity(batch.quantity_remaining, batch.unit, targetUnit) ?? 0;
          }
        }
        return total;
      },
    };
  })();

  snapshotCache.set(supabase, promise);
  return promise;
}
