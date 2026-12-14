import type { LLMProvider, ParsedIngredient } from "./types";

export type SubstituteResult = {
  found: boolean;
  substituteName: string | null;
  ingredients: ParsedIngredient[];
  instructions: string;
};

const SYSTEM_PROMPT =
  "You are helping simplify a recipe for a home cook who would rather buy a " +
  "ready-made base component from the store than make it from scratch - " +
  "things like pizza base/dough, puri, naan, roti, pasta, pie crust, or " +
  "bread. Given a recipe's ingredient list and instructions, decide whether " +
  "any of the ingredients exist ONLY to prepare such a from-scratch base " +
  "component (e.g. flour, yeast, extra oil/water/sugar/salt used solely to " +
  "knead a dough). If so, remove exactly those ingredients and replace them " +
  "with ONE new ingredient representing the ready-made store-bought " +
  "equivalent (e.g. \"Pizza Base\", \"Puri\", \"Naan\"), with a sensible " +
  "amount and unit (e.g. amount 1, unit \"pc\" or \"pack\"). Leave every " +
  "other ingredient (fillings, toppings, sauces, spices, etc.) untouched. " +
  "Rewrite the instructions to skip the from-scratch preparation steps for " +
  "that component and instead say to use the store-bought item directly, " +
  "keeping every other step unchanged. Return ONLY a valid JSON object with " +
  'keys: found (boolean), substituteName (string, the new ingredient\'s ' +
  "name, or null if found is false), ingredients (array of objects with " +
  "name, amount, unit - the FULL updated ingredient list, not just the " +
  "changed ones), instructions (string, the FULL updated instructions " +
  "text). If no from-scratch base component is found, set found to false " +
  "and return the ingredients and instructions completely unchanged.";

type SubstituteInput = {
  title: string;
  instructions: string;
  ingredients: ParsedIngredient[];
};

function buildUserPrompt(input: SubstituteInput): string {
  return (
    `Recipe title: ${input.title}\n\n` +
    `Ingredients:\n${JSON.stringify(input.ingredients)}\n\n` +
    `Instructions:\n${input.instructions}`
  );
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

function parseModelJson(raw: string): SubstituteResult | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");

  let data: unknown;
  try {
    data = JSON.parse(cleaned);
  } catch {
    return null;
  }

  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  const found = obj.found === true;
  const instructions = typeof obj.instructions === "string" ? obj.instructions : null;
  if (!instructions) return null;

  const ingredients = Array.isArray(obj.ingredients)
    ? obj.ingredients.map(normalizeIngredient).filter((i): i is ParsedIngredient => i !== null)
    : [];
  if (ingredients.length === 0) return null;

  return {
    found,
    substituteName: typeof obj.substituteName === "string" ? obj.substituteName : null,
    ingredients,
    instructions,
  };
}

async function tryGroq(input: Parameters<typeof buildUserPrompt>[0]): Promise<SubstituteResult | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  const { default: Groq } = await import("groq-sdk");
  const client = new Groq({ apiKey });
  const completion = await client.chat.completions.create({
    model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(input) },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  return content ? parseModelJson(content) : null;
}

async function tryGemini(input: Parameters<typeof buildUserPrompt>[0]): Promise<SubstituteResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
    contents: buildUserPrompt(input),
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: "application/json",
    },
  });

  return response.text ? parseModelJson(response.text) : null;
}

async function tryOpenRouter(input: Parameters<typeof buildUserPrompt>[0]): Promise<SubstituteResult | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1" });
  const completion = await client.chat.completions.create({
    model: process.env.OPENROUTER_MODEL || "openrouter/free",
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(input) },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  return content ? parseModelJson(content) : null;
}

async function tryNvidia(input: Parameters<typeof buildUserPrompt>[0]): Promise<SubstituteResult | null> {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) return null;

  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey, baseURL: "https://integrate.api.nvidia.com/v1" });
  const completion = await client.chat.completions.create({
    model: process.env.NVIDIA_MODEL || "openai/gpt-oss-20b",
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(input) },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  return content ? parseModelJson(content) : null;
}

const PROVIDER_TIMEOUT_MS = 20_000;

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
// returns the first successful parse - same fallback shape as
// src/lib/recipes/extractLLM.ts, just a different prompt/schema.
export async function substituteReadyMadeBase(input: SubstituteInput): Promise<SubstituteResult | null> {
  const providers: [LLMProvider, (input: SubstituteInput) => Promise<SubstituteResult | null>][] = [
    ["groq", tryGroq],
    ["gemini", tryGemini],
    ["openrouter", tryOpenRouter],
    ["nvidia", tryNvidia],
  ];

  for (const [provider, tryProvider] of providers) {
    try {
      const result = await withTimeout(tryProvider(input), PROVIDER_TIMEOUT_MS, provider);
      if (result) return result;
    } catch (err) {
      console.error(`Ready-made substitution provider ${provider} failed:`, err);
    }
  }

  return null;
}
