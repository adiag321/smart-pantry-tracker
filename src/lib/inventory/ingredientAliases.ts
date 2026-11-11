// Curated list of canonical tokens used to merge near-duplicate names -
// both recipe ingredients in the aggregated shopping list (PRD section 3K:
// "oil" and "olive oil" both really just need "oil" bought, "yogurt" and
// "thick yogurt" both need "yogurt") and products in the catalog ("Milk"
// and "Great Value Whole Milk" are the same item under different names).
// Intentionally a short, hand-maintained list rather than fuzzy/NLP
// matching: each entry is matched as a whole word, not a substring, so
// adding "flour" here won't accidentally fold in "flower" or
// "cauliflower". Extend this list as new near-duplicates turn up.
const CANONICAL_TOKENS = ["oil", "yogurt", "milk"];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Returns the canonical grouping key for an ingredient name - the matched
// token if the name contains one of CANONICAL_TOKENS as a whole word,
// otherwise the name itself (lowercased) so unrelated ingredients still
// group with their exact-name duplicates as before.
export function canonicalIngredientName(name: string): string {
  const normalized = name.trim().toLowerCase();
  for (const token of CANONICAL_TOKENS) {
    if (new RegExp(`\\b${escapeRegex(token)}\\b`).test(normalized)) {
      return token;
    }
  }
  return normalized;
}
