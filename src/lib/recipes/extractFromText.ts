import type { LLMProvider, ParsedIngredient, ParsedRecipe } from "./types";

export type FreeTextExtractionResult = { recipe: ParsedRecipe; provider: LLMProvider };

// Unlike extractLLM.ts (which extracts from a scraped recipe page), this
// has no source page to ground against - the model is recalling a typical
// recipe for a dish name or free-text description the user typed for their
// weekly meal plan (PRD section 3K). Accuracy depends entirely on the
// model's general knowledge, so there's no structured/Readability fallback
// layer here - if every provider fails or is unconfigured, the caller must
// surface a clear error rather than silently returning an empty recipe.
const SYSTEM_PROMPT =
  "The user will describe a dish they plan to cook, by name or in a few " +
  "words. Produce a typical recipe for it. Return ONLY a valid JSON object " +
  'with keys: title, instructions, ingredients (array of objects with ' +
  "name, amount, unit). instructions should be plain text with steps " +
  "separated by newlines. amount should be a number or null; unit should " +
  "be a short string (e.g. \"cup\", \"oz\") or null. The ingredient name " +
  "must be ONLY the plain grocery/product name - do not include " +
  "preparation instructions (chopped, sliced, diced, minced, slit, " +
  "grated, softened, melted, etc.) or parenthetical notes. For example: " +
  "\"Tomato\" not \"Tomato, Chopped\"; \"Onion\" not \"Onion, Thinly " +
  "Sliced\"; \"Green Chilies\" not \"Green Chilies, Slit\". If the same " +
  "dish uses the same base ingredient more than once in different forms " +
  "(e.g. sliced onions cooked into the base and extra fried onions used " +
  "as garnish), list that ingredient ONCE under its plain base name with " +
  "the combined amount - do not add a second ingredient entry like " +
  "\"Fried Onions\" for the garnish; mention the garnish prep in the " +
  "instructions text instead. If a list of Walmart products is provided, " +
  "prefer naming each ingredient to match the closest Walmart product name " +
  "from that list whenever one reasonably applies, so the ingredient maps " +
  "to something actually sold at Walmart - but still only include " +
  "ingredients the dish actually needs, and do not force a Walmart match " +
  "for ingredients that have none.";

const MAX_INPUT_CHARS = 2_000;
const MAX_WALMART_INGREDIENTS = 300;

function buildUserPrompt(dishText: string, walmartIngredients?: string[]): string {
  const dishLine = `Dish: ${dishText.slice(0, MAX_INPUT_CHARS)}`;
  if (!walmartIngredients || walmartIngredients.length === 0) return dishLine;

  const list = walmartIngredients.slice(0, MAX_WALMART_INGREDIENTS).join(", ");
  return `${dishLine}\n\nAvailable Walmart products: ${list}`;
}

function normalizeIngredient(raw: unknown): ParsedIngredient | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name : null;
  if (!name) return null;
  return {
    name,
    amount: typeof obj.amount === "number" ? obj.amount : null,
    unit: typeof obj.unit === "string" ? obj.unit : null,
  };
}

function parseModelJson(raw: string): ParsedRecipe | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");

  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }

  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  const title = typeof obj.title === "string" ? obj.title : null;
  const instructions = typeof obj.instructions === "string" ? obj.instructions : null;
  if (!title || !instructions) return null;

  const ingredients = Array.isArray(obj.ingredients)
    ? obj.ingredients.map(normalizeIngredient).filter((i): i is ParsedIngredient => i !== null)
    : [];

  return { title, instructions, ingredients };
}

async function tryGroq(dishText: string, walmartIngredients?: string[]): Promise<ParsedRecipe | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  const { default: Groq } = await import("groq-sdk");
  const client = new Groq({ apiKey });
  const completion = await client.chat.completions.create({
    model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(dishText, walmartIngredients) },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  return content ? parseModelJson(content) : null;
}

async function tryGemini(dishText: string, walmartIngredients?: string[]): Promise<ParsedRecipe | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
    contents: buildUserPrompt(dishText, walmartIngredients),
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: "application/json",
    },
  });

  return response.text ? parseModelJson(response.text) : null;
}

async function tryOpenRouter(dishText: string, walmartIngredients?: string[]): Promise<ParsedRecipe | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1" });
  const completion = await client.chat.completions.create({
    model: process.env.OPENROUTER_MODEL || "openrouter/free",
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(dishText, walmartIngredients) },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  return content ? parseModelJson(content) : null;
}

async function tryNvidia(dishText: string, walmartIngredients?: string[]): Promise<ParsedRecipe | null> {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) return null;

  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey, baseURL: "https://integrate.api.nvidia.com/v1" });
  const completion = await client.chat.completions.create({
    model: process.env.NVIDIA_MODEL || "openai/gpt-oss-20b",
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(dishText, walmartIngredients) },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  return content ? parseModelJson(content) : null;
}

const PROVIDER_TIMEOUT_MS = 20_000;

// None of the provider SDKs below were given a request timeout, so a hung
// upstream call left the "Adding…" button spinning indefinitely with no
// way out except reloading the page. Races each provider against a timer
// and moves on (or gives up) if it doesn't respond in time.
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// Tries every LLM provider that has an API key configured, in order, and
// returns the first successful parse plus which provider produced it.
// Unlike extractLLM, there is no fallback extraction method after this -
// the caller is responsible for surfacing a clear error to the user if
// every provider is unconfigured or fails.
export async function extractFromText(
  dishText: string,
  walmartIngredients?: string[],
): Promise<FreeTextExtractionResult | null> {
  const providers: [LLMProvider, (dishText: string, walmartIngredients?: string[]) => Promise<ParsedRecipe | null>][] = [
    ["groq", tryGroq],
    ["gemini", tryGemini],
    ["openrouter", tryOpenRouter],
    ["nvidia", tryNvidia],
  ];

  for (const [provider, tryProvider] of providers) {
    try {
      const recipe = await withTimeout(
        tryProvider(dishText, walmartIngredients),
        PROVIDER_TIMEOUT_MS,
        provider,
      );
      if (recipe) return { recipe, provider };
    } catch (err) {
      console.error(`LLM provider ${provider} failed:`, err);
    }
  }

  return null;
}
