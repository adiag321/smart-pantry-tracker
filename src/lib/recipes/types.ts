export type ParsedIngredient = {
  name: string;
  amount: number | null;
  unit: string | null;
};

export type ParsedRecipe = {
  title: string;
  instructions: string;
  ingredients: ParsedIngredient[];
};

export type LLMProvider = "groq" | "gemini" | "openrouter" | "nvidia";
// "llm" is kept only for rows saved before provider-level tracking existed.
export type ExtractionMethod = "structured" | "readability" | "llm" | LLMProvider;
