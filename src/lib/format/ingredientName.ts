// Recipe ingredient text commonly trails off into prep instructions after a
// comma or parenthetical - "butter, softened", "onion, diced", "tomato,
// chopped", "flour (plus extra for dusting)" - none of which belong in a
// grocery/product name. Strips everything from the first comma/parenthesis
// onward. Shared by ingredient-to-product matching (where this already
// mattered to avoid false negatives) and recipe ingestion (where it's
// applied once at save time so the prep instruction never ends up in the
// stored/displayed ingredient name either).
export function cleanIngredientName(ingredientName: string): string {
  return ingredientName.split(/[,(]/)[0].trim();
}
