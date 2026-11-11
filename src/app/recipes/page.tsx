"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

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
};

type MealPlanRecipe = {
  id: string;
  recipes: Recipe;
};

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

export default function RecipesPage() {
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [mealPlans, setMealPlans] = useState<MealPlan[] | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"this-week" | "all">("this-week");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [removingPlanRecipeId, setRemovingPlanRecipeId] = useState<string | null>(null);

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

  const selectedPlan = mealPlans?.find((p) => p.id === selectedPlanId) ?? mealPlans?.[0] ?? null;
  const thisWeekPlanRecipes = selectedPlan?.meal_plan_recipes ?? [];

  async function handleDeleteAllRecipe(id: string) {
    setDeletingId(id);
    const res = await fetch(`/api/recipes/${id}`, { method: "DELETE" });
    setDeletingId(null);
    setConfirmDeleteId(null);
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

  const loading = recipes === null || mealPlans === null;
  const query = search.trim().toLowerCase();

  const visibleThisWeek = query
    ? thisWeekPlanRecipes.filter(
        (mpr) =>
          mpr.recipes.title.toLowerCase().includes(query) ||
          mpr.recipes.recipe_ingredients?.some((i) =>
            i.standardized_name.toLowerCase().includes(query),
          ),
      )
    : thisWeekPlanRecipes;

  const visibleAll = recipes
    ? query
      ? recipes.filter(
          (r) =>
            r.title.toLowerCase().includes(query) ||
            r.recipe_ingredients?.some((i) =>
              i.standardized_name.toLowerCase().includes(query),
            ),
        )
      : recipes
    : [];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header & View Switcher */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Recipes</h1>
          <p className="mt-1 text-sm text-muted">
            Browse your saved recipes or cook directly from this week&apos;s plan.
          </p>
        </div>

        <div className="inline-flex self-start rounded-full border border-border bg-card p-1 shadow-xs sm:self-auto">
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
          <Link href="/meal-plan" className="font-semibold text-accent hover:underline">
            Manage in Meal Plan →
          </Link>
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
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-xs text-muted hover:bg-surface-subtle hover:text-foreground"
          >
            ✕
          </button>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="animate-pulse space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-14 rounded-2xl border border-border bg-card" />
          ))}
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
                        <svg
                          className="h-4 w-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                          />
                        </svg>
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
                                <span>
                                  {i.required_quantity ? `${i.required_quantity} ` : ""}
                                  {i.unit ? `${i.unit} ` : ""}
                                  {i.standardized_name}
                                </span>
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
                    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4 text-sm">
                      <Link
                        href={`/recipes/${r.id}`}
                        className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover"
                      >
                        Cook &amp; Shopping List →
                      </Link>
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
                        ✕
                      </button>
                    )}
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
                                <span>
                                  {i.required_quantity ? `${i.required_quantity} ` : ""}
                                  {i.unit ? `${i.unit} ` : ""}
                                  {i.standardized_name}
                                </span>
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
                    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4 text-sm">
                      <Link
                        href={`/recipes/${r.id}`}
                        className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover"
                      >
                        Cook &amp; Shopping List →
                      </Link>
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
    </main>
  );
}
