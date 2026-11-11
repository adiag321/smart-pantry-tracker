import * as cheerio from "cheerio";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { extractStructured } from "./extractStructured";
import { extractLLM } from "./extractLLM";
import { extractReadability } from "./extractReadability";
import type { ExtractionMethod, ParsedRecipe } from "./types";

type Recipe = Database["public"]["Tables"]["recipes"]["Row"] & {
  recipe_ingredients: Database["public"]["Tables"]["recipe_ingredients"]["Row"][];
};

function extractPageText(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, nav, footer, header").remove();
  return $("body").text().replace(/\s+/g, " ").trim();
}

async function saveRecipe(
  supabase: SupabaseClient<Database>,
  parsed: ParsedRecipe,
  sourceUrl: string,
  method: ExtractionMethod,
) {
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

  if (recipeError) throw new Error(recipeError.message);

  if (parsed.ingredients.length > 0) {
    const { error: ingredientsError } = await supabase
      .from("recipe_ingredients")
      .insert(
        parsed.ingredients.map((i) => ({
          recipe_id: recipe.id,
          standardized_name: i.name,
          required_quantity: i.amount ?? 0,
          unit: i.unit ?? "",
        })),
      );
    if (ingredientsError) throw new Error(ingredientsError.message);
  }

  return recipe;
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
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SmartPantryBot/1.0)" },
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
    return { ok: true, recipe: { ...recipe, recipe_ingredients: [] }, cached: false };
  } catch (err) {
    return { ok: false, error: (err as Error).message, status: 500 };
  }
}
