import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { StoreName } from "@/lib/inventory/stores";
import type { ExtractedReceiptItem } from "./extractReceipt";
import { matchProducts } from "@/lib/inventory/matchProducts";

type Product = Database["public"]["Tables"]["products"]["Row"];

export type ReceiptLineStatus = "learned" | "matched" | "ambiguous" | "unmatched";

export type ReceiptLineMatch = ExtractedReceiptItem & {
  status: ReceiptLineStatus;
  productId: string | null;
  productName: string | null;
  currentPrice: number | null;
  currentCategory: string | null;
  candidates: { id: string; name: string; price: number | null; category: string | null }[];
  suggestedName: string;
  // When the receipt line was sold by weight (e.g. "1.20 lb" of tomatoes),
  // quantity/unitPrice above are normalized to a per-1-unit price so the
  // product's stored price stays comparable across purchases of different
  // weights - originalQuantity/originalUnit preserve what was actually
  // printed, purely for display on the review screen.
  isWeightNormalized: boolean;
  originalQuantity: number;
  originalUnit: string | null;
};

const WEIGHT_UNITS = new Set(["lb", "lbs", "oz", "kg", "g"]);

function normalizeWeightPricing(
  item: ExtractedReceiptItem,
): Pick<ReceiptLineMatch, "quantity" | "unitPrice" | "isWeightNormalized" | "originalQuantity" | "originalUnit"> {
  const unit = item.unit?.toLowerCase() ?? null;
  const isWeightItem = unit !== null && WEIGHT_UNITS.has(unit) && item.quantity !== 1;

  // Receipts usually print only a single line price for non-weight items
  // (e.g. "KETCHUP ... 3.49"), not a separate per-unit price, so unitPrice
  // comes back null from extraction even though totalPrice/quantity is
  // exactly that per-unit price. Backfill it here so "Update price" has a
  // value to work with for every grocery line, not just weighed produce.
  const fallbackUnitPrice =
    item.unitPrice ?? (item.totalPrice != null && item.quantity > 0 ? item.totalPrice / item.quantity : null);

  if (!isWeightItem) {
    return {
      quantity: item.quantity,
      unitPrice: fallbackUnitPrice != null ? Math.round(fallbackUnitPrice * 100) / 100 : null,
      isWeightNormalized: false,
      originalQuantity: item.quantity,
      originalUnit: unit,
    };
  }

  return {
    quantity: 1,
    unitPrice: fallbackUnitPrice != null ? Math.round(fallbackUnitPrice * 100) / 100 : null,
    isWeightNormalized: true,
    originalQuantity: item.quantity,
    originalUnit: unit,
  };
}

// Raw receipt text is OCR output, not a hand-picked token - normalize just
// enough to make the same physical line printed twice compare equal
// (whitespace/case), without altering the text itself the way
// cleanIngredientName (used by matchProducts) does for clean ingredient
// words.
export function normalizeReceiptText(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

async function loadLearnedAliases(
  supabase: SupabaseClient<Database>,
  rawTexts: string[],
  store: StoreName,
): Promise<Map<string, string>> {
  if (rawTexts.length === 0) return new Map();
  const { data, error } = await supabase
    .from("receipt_item_aliases")
    .select("raw_text, product_id")
    .eq("store", store)
    .in("raw_text", rawTexts);
  if (error) throw new Error(error.message);

  const map = new Map<string, string>();
  for (const row of data) map.set(row.raw_text, row.product_id);
  return map;
}

// Asks an LLM to pick the best-matching existing product (by name) for
// each still-unresolved receipt line, or say there's no good match - this
// only runs for lines that survived the learned-alias and live-matching
// passes below, so it's never called for a receipt scanned a second time
// from the same store. Text-only (no image), so it reuses Gemini's plain
// chat endpoint rather than the vision call in extractReceipt.ts.
async function aiMatchUnresolved(
  unresolved: { rawName: string }[],
  catalogNames: string[],
): Promise<Map<string, { matchName: string | null; suggestedName: string }>> {
  const result = new Map<string, { matchName: string | null; suggestedName: string }>();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || unresolved.length === 0) return result;

  const prompt =
    "You are matching messy grocery receipt line items to a user's existing " +
    "product catalog. For each receipt line, either pick the single best-matching " +
    "catalog product name (it must be copied exactly from the catalog list), or " +
    "null if none of them are plausibly the same product. Also give a clean, " +
    "human-readable product name for the line (expand store abbreviations, " +
    "e.g. 'GV WHOLE MILK' -> 'Whole Milk', 'GV' being a store brand). Return ONLY " +
    "a valid JSON array, same length and order as the input, each element: " +
    '{"matchName": string|null, "suggestedName": string}.\n\n' +
    `Catalog product names:\n${JSON.stringify(catalogNames)}\n\n` +
    `Receipt lines:\n${JSON.stringify(unresolved.map((u) => u.rawName))}`;

  try {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { responseMimeType: "application/json" },
    });
    const raw = response.text;
    if (!raw) return result;

    const cleaned = raw.trim().replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return result;

    parsed.forEach((entry, i) => {
      const source = unresolved[i];
      if (!source || !entry || typeof entry !== "object") return;
      const matchName = typeof entry.matchName === "string" ? entry.matchName : null;
      const suggestedName =
        typeof entry.suggestedName === "string" && entry.suggestedName.trim()
          ? entry.suggestedName.trim()
          : source.rawName;
      result.set(source.rawName, { matchName, suggestedName });
    });
  } catch (err) {
    console.error("aiMatchUnresolved: Gemini call failed:", err);
  }
  return result;
}

export async function matchReceiptItems(
  supabase: SupabaseClient<Database>,
  items: ExtractedReceiptItem[],
  store: StoreName,
): Promise<ReceiptLineMatch[]> {
  const normalized = items.map((item) => normalizeReceiptText(item.rawName));
  const learned = await loadLearnedAliases(supabase, normalized, store);

  const learnedProductIds = [...new Set(learned.values())];
  const { data: learnedProducts, error: learnedError } =
    learnedProductIds.length > 0
      ? await supabase.from("products").select("*").in("id", learnedProductIds)
      : { data: [] as Product[], error: null };
  if (learnedError) throw new Error(learnedError.message);
  const learnedById = new Map(learnedProducts.map((p) => [p.id, p]));

  const { data: allStoreProducts, error: storeError } = await supabase
    .from("products")
    .select("*")
    .eq("store", store);
  if (storeError) throw new Error(storeError.message);

  const results: ReceiptLineMatch[] = [];
  const pendingAiIndexes: number[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const pricing = normalizeWeightPricing(item);
    const norm = normalized[i];
    const learnedProductId = learned.get(norm);
    const learnedProduct = learnedProductId ? learnedById.get(learnedProductId) : undefined;

    if (learnedProduct) {
      results.push({
        ...item,
        ...pricing,
        status: "learned",
        productId: learnedProduct.id,
        productName: learnedProduct.name,
        currentPrice: learnedProduct.price,
        currentCategory: learnedProduct.category,
        candidates: [],
        suggestedName: learnedProduct.name,
      });
      continue;
    }

    const liveMatches = (await matchProducts(supabase, item.rawName)).filter(
      (p) => p.store === store,
    );

    if (liveMatches.length === 1) {
      const p = liveMatches[0];
      results.push({
        ...item,
        ...pricing,
        status: "matched",
        productId: p.id,
        productName: p.name,
        currentPrice: p.price,
        currentCategory: p.category,
        candidates: [],
        suggestedName: p.name,
      });
    } else if (liveMatches.length > 1) {
      results.push({
        ...item,
        ...pricing,
        status: "ambiguous",
        productId: null,
        productName: null,
        currentPrice: null,
        currentCategory: null,
        candidates: liveMatches.map((p) => ({ id: p.id, name: p.name, price: p.price, category: p.category })),
        suggestedName: item.rawName,
      });
    } else {
      pendingAiIndexes.push(i);
      results.push({
        ...item,
        ...pricing,
        status: "unmatched",
        productId: null,
        productName: null,
        currentPrice: null,
        currentCategory: null,
        candidates: [],
        suggestedName: item.rawName,
      });
    }
  }

  if (pendingAiIndexes.length > 0) {
    const aiResults = await aiMatchUnresolved(
      pendingAiIndexes.map((i) => ({ rawName: items[i].rawName })),
      allStoreProducts.map((p) => p.name),
    );
    for (const i of pendingAiIndexes) {
      const ai = aiResults.get(items[i].rawName);
      if (!ai) continue;
      const matched = ai.matchName
        ? allStoreProducts.find((p) => p.name === ai.matchName)
        : undefined;
      results[i] = matched
        ? {
            ...results[i],
            status: "matched",
            productId: matched.id,
            productName: matched.name,
            currentPrice: matched.price,
            currentCategory: matched.category,
            suggestedName: matched.name,
          }
        : { ...results[i], suggestedName: ai.suggestedName };
    }
  }

  return results;
}
