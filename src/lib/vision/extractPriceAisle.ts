export type ParsedPriceAisle = {
  name: string | null;
  price: number | null;
  aisle: string | null;
  upc: string | null;
};

// Shopping Trip photo capture (PRD section 3L) - reads a shelf price tag
// or a store-website product listing from a photo. Gemini is the only
// provider used here (not the full extractLLM.ts chain): it's the one
// already-configured provider with multimodal (image) input on the free
// tier, so no new API key or paid vision API is needed. Returns null if
// GEMINI_API_KEY is unset or the model fails/is unparseable - the caller
// must fall back to blank manual entry, never auto-save unconfirmed data.
const SYSTEM_PROMPT =
  "The image shows either a store shelf price tag or a store website " +
  "product listing. Extract the product name, price, aisle/slot code, and " +
  "UPC/barcode if visible. Return ONLY a valid JSON object with keys: " +
  "name, price, aisle, upc. price should be a number (dollars) or null. " +
  "aisle should be a short string (e.g. \"12\", \"A4\") or null. upc should " +
  "be a digit string or null if not visible.";

function parseModelJson(raw: string): ParsedPriceAisle | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");

  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }

  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;

  return {
    name: typeof obj.name === "string" ? obj.name : null,
    price: typeof obj.price === "number" ? obj.price : null,
    aisle: typeof obj.aisle === "string" ? obj.aisle : null,
    upc: typeof obj.upc === "string" ? obj.upc : null,
  };
}

export async function extractPriceAisle(
  imageBase64: string,
  mimeType: string,
): Promise<ParsedPriceAisle | null> {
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
            { text: "Extract the product name, price, aisle, and UPC from this image." },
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
    console.error("extractPriceAisle: Gemini call failed:", err);
    return null;
  }
}
