import { cleanIngredientName } from "@/lib/format/ingredientName";

// Ingredients that come out of the tap rather than the store, so they never
// count as missing, never go on a shopping list and never need stock.
// Plain water only, optionally with a temperature/prep word ("warm water",
// "ice-cold water") - "coconut water" or "rose water" are real groceries
// and are still matched against inventory like anything else.
const ALWAYS_AVAILABLE =
  /^(?:(?:warm|hot|cold|ice[- ]?cold|iced|lukewarm|boiling|boiled|filtered|tap|plain|room[- ]temperature)\s+)?water$/i;

export function isAlwaysAvailable(ingredientName: string): boolean {
  return ALWAYS_AVAILABLE.test(cleanIngredientName(ingredientName).trim());
}
