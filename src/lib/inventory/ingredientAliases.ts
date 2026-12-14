import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

// Canonical-token -> display-name overrides, now stored in the
// `ingredient_aliases` table (see migration 0009) instead of a hardcoded
// array, so new near-duplicate names (PRD section 3K: "oil"/"olive oil",
// "onion"/"fried onions") can be added without a code deploy. A null
// display_name means "pick whichever contributing name is longest" - the
// default behavior; a non-null one (e.g. "onion" -> "Onion") means prep
// variants should always display under that fixed name instead.
export type AliasMap = Map<string, string | null>;

// Per-request cache, keyed on the Supabase client instance: createAdminClient()
// returns a fresh client per request (see src/lib/supabase/admin.ts), so this
// WeakMap scopes the cached alias list to one request's lifetime and is
// garbage-collected with it - callers that loop over many ingredients (e.g.
// the shopping-list route) no longer re-query this table once per ingredient.
const aliasCache = new WeakMap<SupabaseClient<Database>, Promise<AliasMap>>();

export async function loadIngredientAliases(
  supabase: SupabaseClient<Database>,
): Promise<AliasMap> {
  const cached = aliasCache.get(supabase);
  if (cached) return cached;

  const promise = (async () => {
    const { data, error } = await supabase
      .from("ingredient_aliases")
      .select("token, display_name");
    if (error) throw new Error(error.message);
    return new Map(data.map((row) => [row.token, row.display_name]));
  })();

  aliasCache.set(supabase, promise);
  return promise;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Returns the canonical grouping key for an ingredient/product name - the
// matched token if the name contains one of the alias tokens as a whole
// word (optionally pluralized, so "onion" also matches "onions"),
// otherwise the name itself (lowercased) so unrelated names still group
// with their exact-name duplicates as before. Synchronous and pure so
// callers can load the alias map once per request and reuse it across a
// loop instead of re-querying per ingredient.
export function canonicalIngredientName(name: string, aliases: AliasMap): string {
  const normalized = name.trim().toLowerCase();
  for (const token of aliases.keys()) {
    if (new RegExp(`\\b${escapeRegex(token)}s?\\b`).test(normalized)) {
      return token;
    }
  }
  return normalized;
}

// Returns the fixed display name for a canonical token if one is defined,
// otherwise null to signal "pick the longest contributing name instead".
export function canonicalDisplayName(canonical: string, aliases: AliasMap): string | null {
  return aliases.get(canonical) ?? null;
}
