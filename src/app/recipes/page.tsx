"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TrashIcon } from "@/components/TrashIcon";
import { LoadingMessages, LOADING_MESSAGES_OVERLAY_CLASSNAME as OVERLAY_CLASSNAME } from "@/components/LoadingMessages";

const RECIPES_LOADING_MESSAGES = [
  "Loading your saved recipes…",
  "Matching this week's meal plan…",
  "Almost ready…",
];

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

type Recipe = {
  id: string;
  title: string;
  source_url: string | null;
  instructions: string;
  extraction_method:
    | "structured"
    | "readability"
    | "llm"
    | "groq"
    | "gemini"
    | "openrouter"
    | "nvidia"
    | null;
  recipe_ingredients: {
    id: string;
    standardized_name: string;
    required_quantity: number;
    unit: string;
  }[];
  is_favorite: boolean;
  tags: string[];
};

type MealPlanRecipe = {
  id: string;
  recipes: Recipe;
};

type CookedEntry = {
  id: string;
  cookedAt: string;
  recipeId: string;
  recipeTitle: string;
};

function formatCookedAt(dateStr: string): string {
  const date = new Date(dateStr);
  const diffMs = Date.now() - date.getTime();
  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 1) return "Just now";
  if (diffHours < 24) return `${Math.floor(diffHours)}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type MealPlan = {
  id: string;
  week_start_date: string;
  meal_plan_recipes: MealPlanRecipe[];
};

const METHOD_LABEL: Record<string, string> = {
  structured: "Structured",
  readability: "Parsed",
  llm: "AI",
  groq: "Groq AI",
  gemini: "Gemini AI",
  openrouter: "OpenRouter AI",
  nvidia: "NVIDIA AI",
};

function formatWeek(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function RecipesContent() {
  const searchParams = useSearchParams();
  const openRecipeId = searchParams.get("open");

  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [mealPlans, setMealPlans] = useState<MealPlan[] | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"this-week" | "all" | "recent">("this-week");
  const [recentCooked, setRecentCooked] = useState<CookedEntry[] | null>(null);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteWarning, setDeleteWarning] = useState<{ id: string; message: string } | null>(null);
  const [removingPlanRecipeId, setRemovingPlanRecipeId] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [editingTagsId, setEditingTagsId] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [cookingId, setCookingId] = useState<string | null>(null);
  const [cookedIds, setCookedIds] = useState<Set<string>>(new Set());

  // Deep-link target from other pages (e.g. Shopping Trip's "See Recipe"):
  // jump to the "All" tab, which is guaranteed to contain the recipe
  // regardless of which meal-plan week is currently selected, and expand it.
  // Adjusted during render (not in an effect) when the ?open= param changes,
  // so the right tab is shown on the first paint instead of after a re-render.
  const [handledOpenId, setHandledOpenId] = useState<string | null>(null);
  if (openRecipeId && openRecipeId !== handledOpenId) {
    setHandledOpenId(openRecipeId);
    setActiveTab("all");
    setOpenId(openRecipeId);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/recipes")
      .then((res) => res.json())
      .then((data) => {
        if (active) setRecipes(data.recipes ?? []);
      });

    fetch("/api/meal-plans")
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const plans: MealPlan[] = data.mealPlans ?? [];
        setMealPlans(plans);
        if (plans.length > 0) {
          setSelectedPlanId((prev) => prev ?? plans[0].id);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const fetchRecentCooked = useCallback(() => {
    fetch("/api/recipes/recently-cooked")
      .then((res) => res.json())
      .then((data) => setRecentCooked(data.entries ?? []))
      .catch(() => {
        // Non-critical tab - leave empty on failure
      });
  }, []);

  useEffect(() => {
    fetchRecentCooked();
    // A "Cook This" click dispatches this same event other pages already
    // listen for - picks up the new log entry without a manual refresh.
    window.addEventListener("inventory-updated", fetchRecentCooked);
    return () => window.removeEventListener("inventory-updated", fetchRecentCooked);
  }, [fetchRecentCooked]);

  const selectedPlan = mealPlans?.find((p) => p.id === selectedPlanId) ?? mealPlans?.[0] ?? null;
  const thisWeekPlanRecipes = selectedPlan?.meal_plan_recipes ?? [];

  // Deleting a recipe cascades to every meal plan it's attached to
  // (meal_plan_recipes.recipe_id on delete cascade) with zero warning by
  // default - the API blocks that (409 + mealPlanCount) unless `force` is
  // set, so the first click here surfaces that warning instead of silently
  // vanishing the recipe from someone's planned week; a second click with
  // force=true proceeds anyway.
  async function handleDeleteAllRecipe(id: string, force = false) {
    setDeletingId(id);
    const res = await fetch(`/api/recipes/${id}${force ? "?force=true" : ""}`, {
      method: "DELETE",
    });
    setDeletingId(null);

    if (res.status === 409 && !force) {
      const data = await res.json().catch(() => null);
      setDeleteWarning({ id, message: data?.error ?? "This recipe is used elsewhere." });
      return;
    }

    setConfirmDeleteId(null);
    setDeleteWarning(null);
    if (res.ok) {
      setRecipes((prev) => (prev ? prev.filter((r) => r.id !== id) : null));
      setMealPlans((prev) =>
        prev
          ? prev.map((plan) => ({
              ...plan,
              meal_plan_recipes: plan.meal_plan_recipes.filter((mpr) => mpr.recipes.id !== id),
            }))
          : null,
      );
    }
  }

  async function handleRemoveFromThisWeek(mealPlanRecipeId: string) {
    if (!selectedPlan) return;
    setRemovingPlanRecipeId(mealPlanRecipeId);
    try {
      const res = await fetch(
        `/api/meal-plans/${selectedPlan.id}/recipes?mealPlanRecipeId=${mealPlanRecipeId}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setMealPlans((prev) =>
          prev
            ? prev.map((plan) => {
                if (plan.id !== selectedPlan.id) return plan;
                return {
                  ...plan,
                  meal_plan_recipes: plan.meal_plan_recipes.filter(
                    (mpr) => mpr.id !== mealPlanRecipeId,
                  ),
                };
              })
            : null,
        );
      }
    } catch (err) {
      console.error("Failed to remove recipe from meal plan", err);
    } finally {
      setRemovingPlanRecipeId(null);
    }
  }

  // Favorite toggle + tag editing (PATCH /api/recipes/[id], migration 0012)
  // - optimistic update, reverted on failure.
  async function handleToggleFavorite(r: Recipe) {
    const nextValue = !r.is_favorite;
    setRecipes((prev) =>
      prev ? prev.map((x) => (x.id === r.id ? { ...x, is_favorite: nextValue } : x)) : prev,
    );
    const res = await fetch(`/api/recipes/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_favorite: nextValue }),
    });
    if (!res.ok) {
      setRecipes((prev) =>
        prev ? prev.map((x) => (x.id === r.id ? { ...x, is_favorite: !nextValue } : x)) : prev,
      );
    }
  }

  async function handleSaveTags(recipeId: string) {
    const tags = tagInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const res = await fetch(`/api/recipes/${recipeId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags }),
    });
    if (res.ok) {
      const data = await res.json();
      setRecipes((prev) =>
        prev ? prev.map((x) => (x.id === recipeId ? { ...x, tags: data.recipe.tags } : x)) : prev,
      );
    }
    setEditingTagsId(null);
  }

  // Marks a recipe as cooked (cook_log only - inventory is not changed;
  // same endpoint RecipeModal's "Cook This" button uses) - kept here too
  // since this page's own accordions don't route through that modal.
  async function handleCookRecipe(recipeId: string) {
    setCookingId(recipeId);
    try {
      const res = await fetch(`/api/recipes/${recipeId}/cook`, { method: "POST" });
      if (res.ok) {
        setCookedIds((prev) => new Set(prev).add(recipeId));
        window.dispatchEvent(new Event("inventory-updated"));
      }
    } finally {
      setCookingId(null);
    }
  }

  const loading = recipes === null || mealPlans === null;
  const query = search.trim().toLowerCase();
  const allTags = recipes
    ? [...new Set(recipes.flatMap((r) => r.tags ?? []))].sort((a, b) => a.localeCompare(b))
    : [];

  const visibleThisWeek = query
    ? thisWeekPlanRecipes.filter(
        (mpr) =>
          mpr.recipes.title.toLowerCase().includes(query) ||
          mpr.recipes.recipe_ingredients?.some((i) =>
            i.standardized_name.toLowerCase().includes(query),
          ),
      )
    : thisWeekPlanRecipes;

  const visibleAll = (recipes ?? [])
    .filter((r) => !query || r.title.toLowerCase().includes(query) || r.recipe_ingredients?.some((i) => i.standardized_name.toLowerCase().includes(query)))
    .filter((r) => !favoritesOnly || r.is_favorite)
    .filter((r) => !tagFilter || (r.tags ?? []).includes(tagFilter));

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header & View Switcher */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">Recipes</h1>
          <p className="mt-1 text-sm text-muted">
            Browse your saved recipes or cook directly from this week&apos;s plan.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Link
            href="/meal-plan"
            title="Recipes are added from the Meal Plan tab"
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover"
          >
            + Add in Meal Plan →
          </Link>
          <div className="inline-flex rounded-full border border-border bg-card p-1 shadow-xs">
          <button
            type="button"
            onClick={() => {
              setActiveTab("this-week");
              setOpenId(null);
            }}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-all ${
              activeTab === "this-week"
                ? "bg-accent text-accent-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            This Week ({thisWeekPlanRecipes.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("all");
              setOpenId(null);
            }}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-all ${
              activeTab === "all"
                ? "bg-accent text-accent-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            All ({recipes?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("recent");
              setOpenId(null);
            }}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-all ${
              activeTab === "recent"
                ? "bg-accent text-accent-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            Recently Cooked
          </button>
          </div>
        </div>
      </div>

      {/* Active Plan Context Bar */}
      {activeTab === "this-week" && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle/60 px-4 py-2.5 text-xs text-muted">
          <span>
            {selectedPlan ? (
              <>
                Showing plan for{" "}
                <strong className="font-semibold text-foreground">
                  Week of {formatWeek(selectedPlan.week_start_date)}
                </strong>
              </>
            ) : (
              "No active weekly meal plan found"
            )}
          </span>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative mb-6">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            activeTab === "this-week"
              ? "Search this week's recipes by title or ingredient…"
              : "Search all saved recipes by title or ingredient…"
          }
          className="w-full rounded-2xl border border-border bg-card py-2.5 pl-10 pr-10 text-sm text-foreground shadow-xs placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch("")}
            aria-label="Clear search"
            title="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-xs text-muted hover:bg-surface-subtle hover:text-foreground"
          >
            ✕
          </button>
        )}
      </div>

      {/* Favorites & tag filters - only meaningful once you have a growing
          collection, so scoped to the "All" tab rather than "This Week" */}
      {activeTab === "all" && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
              favoritesOnly
                ? "border-warning/40 bg-warning-soft text-warning"
                : "border-border bg-card text-muted hover:text-foreground"
            }`}
          >
            <span>★</span>
            <span>Favorites</span>
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setTagFilter((prev) => (prev === tag ? null : tag))}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                tagFilter === tag
                  ? "border-accent/40 bg-accent-soft text-accent"
                  : "border-border bg-card text-muted hover:text-foreground"
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="relative">
          <div className="pointer-events-none animate-pulse space-y-3 opacity-40 blur-[1px]">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-14 rounded-2xl border border-border bg-card" />
            ))}
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <LoadingMessages messages={RECIPES_LOADING_MESSAGES} className={OVERLAY_CLASSNAME} />
          </div>
        </div>
      )}

      {/* Tab: "This Week" */}
      {!loading && activeTab === "this-week" && (
        <ul className="space-y-2.5">
          {visibleThisWeek.map((mpr) => {
            const r = mpr.recipes;
            const open = openId === r.id;
            const isRemoving = removingPlanRecipeId === mpr.id;

            return (
              <li
                key={mpr.id}
                className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-colors"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpenId(open ? null : r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setOpenId(open ? null : r.id);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-subtle/40"
                >
                  <div className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-foreground">{r.title}</span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {r.recipe_ingredients?.length ?? 0} ingredients
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    {r.extraction_method && (
                      <span className="hidden rounded-full bg-accent-soft px-2.5 py-0.5 font-medium text-accent sm:inline-block">
                        {METHOD_LABEL[r.extraction_method] ?? r.extraction_method}
                      </span>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveFromThisWeek(mpr.id);
                      }}
                      disabled={isRemoving}
                      title="Remove from this week's meal plan"
                      className="rounded-lg p-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                    >
                      {isRemoving ? (
                        <span className="px-1 text-xs">…</span>
                      ) : (
                        <TrashIcon className="h-4 w-4" />
                      )}
                    </button>
                    <ChevronIcon open={open} />
                  </div>
                </div>

                {open && (
                  <div className="border-t border-border bg-surface-subtle/30 p-4 sm:p-5">
                    <div className="grid gap-6 md:grid-cols-5">
                      {r.recipe_ingredients && r.recipe_ingredients.length > 0 && (
                        <div className="md:col-span-2">
                          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                            Ingredients
                          </h3>
                          <ul className="space-y-1.5 text-sm text-foreground">
                            {r.recipe_ingredients.map((i) => (
                              <li key={i.id} className="flex items-baseline gap-2">
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                                <span>{i.standardized_name}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {r.instructions && (
                        <div className="md:col-span-3">
                          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                            Instructions
                          </h3>
                          <p className="whitespace-pre-line text-sm leading-relaxed text-muted">
                            {r.instructions}
                          </p>
                        </div>
                      )}
                    </div>
                    {cookedIds.has(r.id) && (
                      <p
                        role="status"
                        className="mt-4 rounded-xl border border-accent/30 bg-accent-soft/60 px-3 py-2 text-xs font-medium text-accent"
                      >
                        Marked as cooked. Your inventory was not changed.
                      </p>
                    )}
                    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4 text-sm">
                      {r.source_url && (
                        <a
                          href={r.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-muted underline hover:text-foreground"
                        >
                          Original source ↗
                        </a>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCookRecipe(r.id);
                        }}
                        disabled={cookingId === r.id || cookedIds.has(r.id)}
                        title="Mark this recipe as cooked (inventory is not changed)"
                        className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover disabled:opacity-50"
                      >
                        {cookingId === r.id ? "Saving…" : cookedIds.has(r.id) ? "✓ Cooked" : "🍳 Cook This"}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}

          {visibleThisWeek.length === 0 && thisWeekPlanRecipes.length > 0 && (
            <li className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted">
              No recipes in this week match &quot;{search}&quot;.
            </li>
          )}

          {thisWeekPlanRecipes.length === 0 && (
            <li className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center">
              <p className="text-sm text-muted">
                No recipes scheduled for this week yet.
              </p>
              <Link
                href="/meal-plan"
                className="mt-4 inline-block rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover"
              >
                Plan Dishes in Meal Plan
              </Link>
            </li>
          )}
        </ul>
      )}

      {/* Tab: "All" */}
      {!loading && activeTab === "all" && (
        <ul className="space-y-2.5">
          {visibleAll.map((r) => {
            const open = openId === r.id;
            return (
              <li
                key={r.id}
                className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-colors"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpenId(open ? null : r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setOpenId(open ? null : r.id);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-subtle/40"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleFavorite(r);
                    }}
                    title={r.is_favorite ? "Remove from favorites" : "Mark as favorite"}
                    className={`shrink-0 text-lg leading-none transition-colors ${
                      r.is_favorite ? "text-warning" : "text-border-strong hover:text-warning"
                    }`}
                  >
                    {r.is_favorite ? "★" : "☆"}
                  </button>
                  <div className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-foreground">{r.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                      <span>{r.recipe_ingredients?.length ?? 0} ingredients</span>
                      {(r.tags ?? []).map((tag) => (
                        <span key={tag} className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
                          {tag}
                        </span>
                      ))}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    {r.extraction_method && (
                      <span className="hidden rounded-full bg-accent-soft px-2.5 py-0.5 font-medium text-accent sm:inline-block">
                        {METHOD_LABEL[r.extraction_method] ?? r.extraction_method}
                      </span>
                    )}
                    {confirmDeleteId === r.id ? (
                      <span
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          onClick={() => handleDeleteAllRecipe(r.id)}
                          disabled={deletingId === r.id}
                          className="rounded-full bg-danger px-2.5 py-1 font-semibold text-white disabled:opacity-50"
                        >
                          {deletingId === r.id ? "Deleting…" : "Confirm"}
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-1 text-muted hover:text-foreground"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(r.id);
                        }}
                        title="Delete recipe permanently"
                        className="rounded-lg p-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    )}
                    <ChevronIcon open={open} />
                  </div>
                </div>

                {deleteWarning?.id === r.id && (
                  <div
                    className="flex items-center justify-between gap-3 border-t border-warning/30 bg-warning-soft px-4 py-2.5 text-xs font-medium text-warning"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span>{deleteWarning.message}</span>
                    <span className="flex shrink-0 items-center gap-2">
                      <button
                        onClick={() => handleDeleteAllRecipe(r.id, true)}
                        disabled={deletingId === r.id}
                        className="rounded-full bg-danger px-2.5 py-1 font-semibold text-white disabled:opacity-50"
                      >
                        {deletingId === r.id ? "Deleting…" : "Delete anyway"}
                      </button>
                      <button
                        onClick={() => {
                          setDeleteWarning(null);
                          setConfirmDeleteId(null);
                        }}
                        className="px-1.5 py-1 text-warning/80 hover:text-warning"
                      >
                        Cancel
                      </button>
                    </span>
                  </div>
                )}

                {open && (
                  <div className="border-t border-border bg-surface-subtle/30 p-4 sm:p-5">
                    <div className="grid gap-6 md:grid-cols-5">
                      {r.recipe_ingredients && r.recipe_ingredients.length > 0 && (
                        <div className="md:col-span-2">
                          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                            Ingredients
                          </h3>
                          <ul className="space-y-1.5 text-sm text-foreground">
                            {r.recipe_ingredients.map((i) => (
                              <li key={i.id} className="flex items-baseline gap-2">
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                                <span>{i.standardized_name}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {r.instructions && (
                        <div className="md:col-span-3">
                          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                            Instructions
                          </h3>
                          <p className="whitespace-pre-line text-sm leading-relaxed text-muted">
                            {r.instructions}
                          </p>
                        </div>
                      )}
                    </div>
                    {cookedIds.has(r.id) && (
                      <p
                        role="status"
                        className="mt-4 rounded-xl border border-accent/30 bg-accent-soft/60 px-3 py-2 text-xs font-medium text-accent"
                      >
                        Marked as cooked. Your inventory was not changed.
                      </p>
                    )}
                    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4 text-sm">
                      {r.source_url && (
                        <a
                          href={r.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-muted underline hover:text-foreground"
                        >
                          Original source ↗
                        </a>
                      )}
                      {editingTagsId === r.id ? (
                        <span
                          className="flex flex-1 items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            value={tagInput}
                            onChange={(e) => setTagInput(e.target.value)}
                            placeholder="quick, vegetarian, kid-friendly…"
                            autoFocus
                            className="flex-1 rounded-lg border border-border bg-surface-subtle/60 px-2.5 py-1 text-xs text-foreground focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                          />
                          <button
                            onClick={() => handleSaveTags(r.id)}
                            className="rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground hover:bg-accent-hover"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingTagsId(null)}
                            className="text-xs font-medium text-muted hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setTagInput((r.tags ?? []).join(", "));
                            setEditingTagsId(r.id);
                          }}
                          className="ml-auto text-xs font-medium text-muted hover:text-accent"
                        >
                          Edit tags
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCookRecipe(r.id);
                        }}
                        disabled={cookingId === r.id || cookedIds.has(r.id)}
                        title="Mark this recipe as cooked (inventory is not changed)"
                        className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover disabled:opacity-50"
                      >
                        {cookingId === r.id ? "Saving…" : cookedIds.has(r.id) ? "✓ Cooked" : "🍳 Cook This"}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}

          {visibleAll.length === 0 && (recipes?.length ?? 0) > 0 && (
            <li className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted">
              No saved recipes match &quot;{search}&quot;.
            </li>
          )}

          {recipes && recipes.length === 0 && (
            <li className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center">
              <p className="text-sm text-muted">
                No recipes saved yet. Add dishes from{" "}
                <Link href="/meal-plan" className="font-semibold text-accent underline">
                  Meal Plan
                </Link>
                .
              </p>
            </li>
          )}
        </ul>
      )}

      {/* Tab: "Recently Cooked" - backed by cook_log (migration 0012),
          written whenever "Cook This" is used from the recipe modal */}
      {activeTab === "recent" && (
        <ul className="space-y-2.5">
          {recentCooked === null && (
            <li className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted">
              Loading…
            </li>
          )}
          {recentCooked?.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("all");
                  setOpenId(entry.recipeId);
                }}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 text-left shadow-xs transition-colors hover:bg-surface-subtle/40"
              >
                <span className="truncate font-semibold text-foreground">{entry.recipeTitle}</span>
                <span className="shrink-0 text-xs text-muted">{formatCookedAt(entry.cookedAt)}</span>
              </button>
            </li>
          ))}
          {recentCooked && recentCooked.length === 0 && (
            <li className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center">
              <p className="text-sm text-muted">
                Nothing cooked yet - use &quot;🍳 Cook This&quot; from a recipe&apos;s detail view to log it here and deduct its ingredients from inventory.
              </p>
            </li>
          )}
        </ul>
      )}
    </main>
  );
}

export default function RecipesPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-6xl px-4 py-8 text-sm text-muted sm:px-6">
          Loading recipes…
        </main>
      }
    >
      <RecipesContent />
    </Suspense>
  );
}
