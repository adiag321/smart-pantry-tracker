"use client";

import { useEffect, useState } from "react";

type Recipe = {
  id: string;
  title: string;
  source_url: string | null;
  instructions: string;
  recipe_ingredients: {
    id: string;
    standardized_name: string;
    required_quantity: number;
    unit: string;
  }[];
};

interface RecipeModalProps {
  recipeId: string | null;
  onClose: () => void;
  // Meal Plan opens recipes just to look at them, so it hides the button;
  // Home's What to Cook keeps it.
  showCookButton?: boolean;
}

export function RecipeModal({ recipeId, onClose, showCookButton = true }: RecipeModalProps) {
  // Keyed by recipe id, so loading/cooked state for a previously opened
  // recipe never leaks into the next one and nothing has to be reset
  // synchronously when recipeId changes.
  const [loaded, setLoaded] = useState<{ id: string; recipe: Recipe | null } | null>(null);
  const [cooking, setCooking] = useState(false);
  const [cookedFor, setCookedFor] = useState<string | null>(null);
  const [cookError, setCookError] = useState<{ id: string; message: string } | null>(null);

  const loadingRecipe = recipeId !== null && loaded?.id !== recipeId;
  const recipe = !loadingRecipe ? loaded?.recipe ?? null : null;
  const cooked = recipeId !== null && cookedFor === recipeId;
  const cookErrorMessage = cookError && cookError.id === recipeId ? cookError.message : null;

  useEffect(() => {
    if (!recipeId) return;

    let active = true;
    fetch(`/api/recipes/${recipeId}`)
      .then((res) => res.json())
      .then((data) => {
        if (active) setLoaded({ id: recipeId, recipe: data.recipe ?? null });
      })
      .catch(() => {
        if (active) setLoaded({ id: recipeId, recipe: null });
      });

    return () => {
      active = false;
    };
  }, [recipeId]);

  // Handle escape key
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  if (!recipeId) return null;

  // Records the dish as cooked (POST .../cook writes cook_log only - it
  // does not touch inventory), then nudges the Recently Cooked / Cooked
  // This Week views to refresh via the shared "inventory-updated" event.
  async function handleCook() {
    if (!recipeId) return;
    setCooking(true);
    setCookError(null);
    try {
      const res = await fetch(`/api/recipes/${recipeId}/cook`, { method: "POST" });
      if (res.ok) {
        setCookedFor(recipeId);
        window.dispatchEvent(new Event("inventory-updated"));
      } else {
        const data = await res.json().catch(() => ({}));
        setCookError({ id: recipeId, message: data.error ?? "Could not mark as cooked." });
      }
    } catch {
      setCookError({ id: recipeId, message: "Could not mark as cooked." });
    } finally {
      setCooking(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
    >
      {/* Backdrop - clicking outside the modal closes it */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
      />

      {/* Modal Dialog Window */}
      <div className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4.5">
          <div className="min-w-0 flex-1 pr-4">
            <h2 className="font-serif truncate text-xl font-semibold text-foreground sm:text-2xl">
              {recipe?.title ?? (loadingRecipe ? "Loading recipe…" : "Recipe Details")}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {recipe?.source_url && (
              <a
                href={recipe.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-medium text-muted transition-colors hover:text-foreground sm:inline-flex"
              >
                Source ↗
              </a>
            )}
            {recipe && showCookButton && (
              <button
                type="button"
                onClick={handleCook}
                disabled={cooking || cooked}
                title="Mark this recipe as cooked (inventory is not changed)"
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover disabled:opacity-50"
              >
                {cooking ? "Saving…" : cooked ? "✓ Cooked" : "🍳 Cook This"}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              title="Close"
              className="rounded-full p-1.5 text-muted hover:bg-surface-subtle hover:text-foreground"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loadingRecipe && (
            <div className="space-y-4 animate-pulse py-4">
              <div className="h-6 w-3/4 rounded bg-surface-subtle" />
              <div className="h-28 rounded-2xl bg-surface-subtle" />
              <div className="h-32 rounded-2xl bg-surface-subtle" />
            </div>
          )}

          {!loadingRecipe && !recipe && (
            <div className="py-12 text-center text-sm text-muted">
              Could not load recipe details.
            </div>
          )}

          {cooked && (
            <div
              role="status"
              className="mb-5 rounded-2xl border border-accent/30 bg-accent-soft/60 px-4 py-3 text-sm font-medium text-accent"
            >
              Marked as cooked. Your inventory was not changed.
            </div>
          )}

          {cookErrorMessage && (
            <div
              role="alert"
              className="mb-5 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
            >
              {cookErrorMessage}
            </div>
          )}

          {recipe && (
            <div className="grid gap-6 sm:grid-cols-5">
              {recipe.recipe_ingredients && recipe.recipe_ingredients.length > 0 && (
                <div className="sm:col-span-2">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
                    Ingredients ({recipe.recipe_ingredients.length})
                  </h3>
                  <ul className="space-y-2 text-sm text-foreground">
                    {recipe.recipe_ingredients.map((ing) => (
                      <li key={ing.id} className="flex items-baseline gap-2.5">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                        <span>{ing.standardized_name}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {recipe.instructions && (
                <div className="sm:col-span-3">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
                    Instructions
                  </h3>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-muted">
                    {recipe.instructions}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
