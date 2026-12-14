import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { loadIngredientAliases, canonicalIngredientName } from "./ingredientAliases";

// Computes and persists `canonical_ingredient` for any product that
// doesn't have one yet. New rows get it set at write time (see
// findMatchingProduct.ts and the /api/products/resolve, /api/inventory
// routes); this only catches rows written before the column existed, so
// it's a no-op fast path (one empty-result query) once everything's
// backfilled. Cheap enough to call defensively from every matching path
// (matchProducts, findMatchingProduct) rather than relying on catalog
// reads (mergeDuplicateProducts) having run first.
// Per-request cache, keyed on the Supabase client instance (see the matching
// comment in ingredientAliases.ts) - this backfill is a defensive no-op once
// everything's already backfilled, but running its "any null rows left?"
// query and per-row update loop once per ingredient in a shopping-list-style
// loop was serializing the whole request. One run per request is enough.
const backfillCache = new WeakMap<SupabaseClient<Database>, Promise<void>>();

export async function backfillCanonicalIngredients(
  supabase: SupabaseClient<Database>,
): Promise<void> {
  const cached = backfillCache.get(supabase);
  if (cached) return cached;

  const promise = (async () => {
    const { data: products, error } = await supabase
      .from("products")
      .select("id, name")
      .is("canonical_ingredient", null);
    if (error) throw new Error(error.message);
    if (!products || products.length === 0) return;

    const aliases = await loadIngredientAliases(supabase);
    await Promise.all(
      products.map((p) => {
        const canonical = canonicalIngredientName(p.name, aliases);
        return supabase
          .from("products")
          .update({ canonical_ingredient: canonical })
          .eq("id", p.id)
          .then(({ error: updateError }) => {
            if (updateError) throw new Error(updateError.message);
          });
      }),
    );
  })();

  backfillCache.set(supabase, promise);
  return promise;
}
