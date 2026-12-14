import * as cheerio from "cheerio";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { extractStructured } from "./extractStructured";
import { extractLLM } from "./extractLLM";
import { extractReadability } from "./extractReadability";
import type { ExtractionMethod, ParsedRecipe } from "./types";
import { cleanIngredientName } from "@/lib/format/ingredientName";

type Recipe = Database["public"]["Tables"]["recipes"]["Row"] & {
  recipe_ingredients: Database["public"]["Tables"]["recipe_ingredients"]["Row"][];
};

function extractPageText(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, nav, footer, header").remove();
  return $("body").text().replace(/\s+/g, " ").trim();
}

// Returns null (instead of throwing) specifically on a unique-violation
// against recipes_source_url_key (migration 0011) - the caller treats that
// as "someone else just inserted this URL, go read what they wrote"
// instead of a real failure, closing the race where two concurrent
// requests for the same URL both passed the earlier "not found yet" check.
async function saveRecipe(
  supabase: SupabaseClient<Database>,
  parsed: ParsedRecipe,
  sourceUrl: string,
  method: ExtractionMethod,
): Promise<Recipe | null> {
  const { data: recipe, error: recipeError } = await supabase
    .from("recipes")
    .insert({
      title: parsed.title,
      source_url: sourceUrl,
      instructions: parsed.instructions,
      extraction_method: method,
    })
    .select()
    .single();

  if (recipeError) {
    if (recipeError.code === "23505") return null;
    throw new Error(recipeError.message);
  }

  let insertedIngredients: Database["public"]["Tables"]["recipe_ingredients"]["Row"][] = [];
  if (parsed.ingredients.length > 0) {
    const { data: ingredients, error: ingredientsError } = await supabase
      .from("recipe_ingredients")
      .insert(
        parsed.ingredients.map((i) => ({
          recipe_id: recipe.id,
          standardized_name: cleanIngredientName(i.name),
          required_quantity: i.amount ?? 0,
          unit: i.unit ?? "",
        })),
      )
      .select();
    if (ingredientsError) throw new Error(ingredientsError.message);
    insertedIngredients = ingredients;
  }

  return { ...recipe, recipe_ingredients: insertedIngredients };
}

export type IngestResult =
  | { ok: true; recipe: Recipe; cached: boolean }
  | { ok: false; error: string; status: number };

// Recipe ingestion (PRD section 3B): check DB first, then try extraction
// engines in order - structured JSON-LD (no API cost, no rate limit), LLM
// (only for sites without structured data), Readability DOM parsing as a
// last resort so the user gets something even if both prior steps fail.
// Shared between /api/recipes (standalone) and /api/meal-plans/[id]/recipes
// (URL-paste mode) so both entry points behave identically.
export async function ingestRecipeFromUrl(
  supabase: SupabaseClient<Database>,
  url: string,
): Promise<IngestResult> {
  const { data: existing } = await supabase
    .from("recipes")
    .select("*, recipe_ingredients(*)")
    .eq("source_url", url)
    .maybeSingle();

  if (existing) {
    return { ok: true, recipe: existing, cached: true };
  }

  let html: string;
  try {
    // No timeout here previously meant a slow/hanging source site left
    // the "Adding…" button spinning with no way out but reloading.
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SmartPantryBot/1.0)" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Fetch failed with status ${res.status}`);
    html = await res.text();
  } catch (err) {
    return { ok: false, error: `Could not fetch URL: ${(err as Error).message}`, status: 400 };
  }

  let parsed: ParsedRecipe | null = null;
  let method: ExtractionMethod = "structured";

  try {
    parsed = await extractStructured(html);
  } catch (err) {
    console.error("Structured extraction failed:", err);
  }

  if (!parsed) {
    try {
      const result = await extractLLM(extractPageText(html));
      if (result) {
        parsed = result.recipe;
        method = result.provider;
      }
    } catch (err) {
      console.error("LLM extraction failed:", err);
    }
  }

  if (!parsed) {
    method = "readability";
    try {
      parsed = extractReadability(html, url);
    } catch (err) {
      console.error("Readability extraction failed:", err);
    }
  }

  if (!parsed) {
    return { ok: false, error: "Could not extract a recipe from this URL", status: 422 };
  }

  try {
    const recipe = await saveRecipe(supabase, parsed, url, method);
    if (recipe) {
      return { ok: true, recipe, cached: false };
    }

    // Lost the race to a concurrent request for the same URL - read back
    // what it wrote instead of failing.
    const { data: existingAfterRace, error: refetchError } = await supabase
      .from("recipes")
      .select("*, recipe_ingredients(*)")
      .eq("source_url", url)
      .maybeSingle();
    if (refetchError) throw new Error(refetchError.message);
    if (!existingAfterRace) {
      return { ok: false, error: "Could not save or find this recipe", status: 500 };
    }
    return { ok: true, recipe: existingAfterRace, cached: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message, status: 500 };
  }
}
