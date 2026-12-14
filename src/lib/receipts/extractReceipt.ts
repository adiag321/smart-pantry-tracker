export type ExtractedReceiptItem = {
  rawName: string;
  quantity: number;
  unit: string | null;
  unitPrice: number | null;
  totalPrice: number | null;
  isGrocery: boolean;
};

export type ExtractedReceipt = {
  store: string | null;
  date: string | null;
  items: ExtractedReceiptItem[];
};

// Reads a whole grocery receipt photo (multiple line items, as opposed to
// src/lib/vision/extractPriceAisle.ts's single shelf-tag/listing photo).
// Same reasoning for picking Gemini: it's the only already-configured
// provider with multimodal input, so no new API key/vendor is introduced.
// Returns null (never throws) if GEMINI_API_KEY is unset or the model
// fails/is unparseable - callers must fall back to manual entry, never
// auto-save unconfirmed data.
const SYSTEM_PROMPT =
  "The image is a photo of a grocery store receipt. Extract every " +
  "purchased line item - ignore subtotals, tax, totals, coupons, and " +
  "loyalty-program lines. Return ONLY a valid JSON object with keys: " +
  "store (the store name as printed, or null), date (the purchase date " +
  "as printed, or null), items (an array). Each item has: rawName (the " +
  "product name exactly as printed on the receipt, including any store " +
  "abbreviations - do not clean it up), quantity (a number - for items " +
  "sold by weight this is the weight, e.g. 1.2 for '1.20 lb'; default 1 " +
  "if not shown), unit (a short string for what quantity is measured in " +
  "if shown, e.g. 'lb', 'oz', 'kg', 'g', or null if the receipt just " +
  "shows a count of items), unitPrice (a number in dollars - the printed " +
  "per-unit or per-pound price, or null if not shown), totalPrice (a " +
  "number in dollars for the full line, or null if not shown), isGrocery " +
  "(boolean - true for food/grocery/kitchen consumable items such as " +
  "produce, dairy, meat, pantry staples, beverages, snacks; false for " +
  "non-food items such as household supplies, paper goods, cleaning " +
  "products, electronics, clothing, gift cards, pharmacy/health items, " +
  "bags, deposits, or fees).";

function parseModelJson(raw: string): ExtractedReceipt | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");

  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }

  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.items)) return null;

  const items: ExtractedReceiptItem[] = [];
  for (const raw of obj.items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.rawName !== "string" || !item.rawName.trim()) continue;
    items.push({
      rawName: item.rawName.trim(),
      quantity: typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1,
      unit: typeof item.unit === "string" && item.unit.trim() ? item.unit.trim().toLowerCase() : null,
      unitPrice: typeof item.unitPrice === "number" ? item.unitPrice : null,
      totalPrice: typeof item.totalPrice === "number" ? item.totalPrice : null,
      isGrocery: item.isGrocery !== false,
    });
  }
  if (items.length === 0) return null;

  return {
    store: typeof obj.store === "string" ? obj.store : null,
    date: typeof obj.date === "string" ? obj.date : null,
    items,
  };
}

export async function extractReceipt(
  imageBase64: string,
  mimeType: string,
): Promise<ExtractedReceipt | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType, data: imageBase64 } },
            { text: "Extract every purchased line item from this receipt." },
          ],
        },
      ],
      config: {
        systemInstruction: SYSTEM_PROMPT,
        responseMimeType: "application/json",
      },
    });

    return response.text ? parseModelJson(response.text) : null;
  } catch (err) {
    console.error("extractReceipt: Gemini call failed:", err);
    return null;
  }
}
