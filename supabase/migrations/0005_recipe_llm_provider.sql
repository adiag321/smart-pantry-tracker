-- Surfaces which specific LLM provider generated a recipe (PRD section
-- 3B/3K UI) instead of the generic "llm" label - extraction_method now
-- also accepts provider names when the LLM path was used. "llm" stays in
-- the allowed set (rather than being migrated away) so pre-existing rows
-- saved before this change don't violate the constraint - new rows just
-- won't use that value going forward.
alter table recipes drop constraint recipes_extraction_method_check;
alter table recipes
  add constraint recipes_extraction_method_check check (
    extraction_method in (
      'structured', 'readability', 'llm', 'groq', 'gemini', 'openrouter', 'nvidia'
    )
  );
