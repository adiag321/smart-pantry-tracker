"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Recipe = {
  id: string;
  title: string;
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

type ShoppingItem = {
  ingredient: string;
  neededQuantity: number;
  unit: string | null;
  store: "Walmart" | "HEB" | null;
  aisle: string | null;
  price: number | null;
  category: string;
};

type Mode = "text" | "url" | "existing";

const MODES: { id: Mode; label: string }[] = [
  { id: "text", label: "Describe a dish" },
  { id: "url", label: "Paste a URL" },
  { id: "existing", label: "Pick saved" },
];

function mondayOfThisWeek(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diff);
  return monday.toISOString().slice(0, 10);
}

function formatWeek(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function MealPlanPage() {
  const [mealPlans, setMealPlans] = useState<MealPlan[] | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [weekStartDate, setWeekStartDate] = useState("");
  const [showNewWeek, setShowNewWeek] = useState(false);
  const [showAddRecipe, setShowAddRecipe] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState("");
  const [mode, setMode] = useState<Mode>("text");
  const [url, setUrl] = useState("");
  const [recipeId, setRecipeId] = useState("");
  const [dishText, setDishText] = useState("");
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState("");
  const [deletingRecipeId, setDeletingRecipeId] = useState<string | null>(null);
  const [shoppingList, setShoppingList] = useState<Record<string, ShoppingItem[]> | null>(null);
  const [listLoading, setListLoading] = useState(false);

  const loadMealPlans = useCallback(async () => {
    const res = await fetch("/api/meal-plans");
    const data = await res.json();
    if (res.ok) {
      const plans: MealPlan[] = data.mealPlans ?? [];
      setMealPlans(plans);
      setSelectedPlanId((prev) => prev ?? (plans[0]?.id ?? null));
    }
  }, []);

  const loadRecipes = useCallback(async () => {
    const res = await fetch("/api/recipes");
    const data = await res.json();
    if (res.ok) setRecipes(data.recipes ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/meal-plans")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        const plans: MealPlan[] = ok ? (data.mealPlans ?? []) : [];
        setMealPlans(plans);
        if (plans.length > 0) {
          setSelectedPlanId((prev) => prev ?? plans[0].id);
        }
      });

    fetch("/api/recipes")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active || !ok) return;
        setRecipes(data.recipes ?? []);
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedPlan = mealPlans?.find((p) => p.id === selectedPlanId) ?? null;

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!weekStartDate) return;
    setCreateLoading(true);
    setCreateError("");
    try {
      const res = await fetch("/api/meal-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStartDate }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error ?? "Failed to create meal plan");
        return;
      }
      setShoppingList(null);
      setSelectedPlanId(data.mealPlan.id);
      setShowNewWeek(false);
      await loadMealPlans();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : "Failed to create meal plan");
    } finally {
      setCreateLoading(false);
    }
  }

  async function handleAddRecipe(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlanId) return;
    setAddError("");
    setAddLoading(true);

    const body =
      mode === "url" ? { url } : mode === "text" ? { dishText } : { recipeId };
    const res = await fetch(`/api/meal-plans/${selectedPlanId}/recipes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setAddLoading(false);

    if (!res.ok) {
      setAddError(data.error ?? "Failed to add recipe");
      return;
    }

    setUrl("");
    setRecipeId("");
    setDishText("");
    setShowAddRecipe(false);
    setShoppingList(null);
    void loadMealPlans();
    void loadRecipes();
  }

  async function handleDeleteRecipe(mealPlanRecipeId: string) {
    if (!selectedPlanId) return;
    setDeletingRecipeId(mealPlanRecipeId);
    try {
      const res = await fetch(
        `/api/meal-plans/${selectedPlanId}/recipes?mealPlanRecipeId=${mealPlanRecipeId}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setMealPlans((prev) =>
          prev
            ? prev.map((plan) => {
                if (plan.id !== selectedPlanId) return plan;
                return {
                  ...plan,
                  meal_plan_recipes: plan.meal_plan_recipes.filter(
                    (mpr) => mpr.id !== mealPlanRecipeId,
                  ),
                };
              })
            : null,
        );
        setShoppingList(null);
      }
    } catch (err) {
      console.error("Failed to delete recipe from meal plan", err);
    } finally {
      setDeletingRecipeId(null);
    }
  }

  async function handleShoppingList() {
    if (!selectedPlanId) return;
    setListLoading(true);
    setShoppingList(null);
    const res = await fetch(`/api/meal-plans/${selectedPlanId}/shopping-list`);
    const data = await res.json();
    setListLoading(false);
    if (res.ok) setShoppingList(data.groupedByDish ?? {});
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Meal Plan</h1>
        <p className="mt-1 text-sm text-muted">
          Plan what you&apos;ll cook this week, then generate one combined shopping list for what&apos;s missing.
        </p>
      </div>

      {/* Week Selector & Action Bar */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {mealPlans?.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setSelectedPlanId(p.id);
                setShoppingList(null);
              }}
              className={`rounded-full px-4 py-2 text-sm font-medium transition-all ${
                selectedPlanId === p.id
                  ? "bg-accent text-accent-foreground shadow-xs"
                  : "border border-border bg-card text-muted hover:border-border-strong hover:text-foreground"
              }`}
            >
              Week of {formatWeek(p.week_start_date)}
            </button>
          ))}
          <button
            onClick={() => {
              const next = !showNewWeek;
              setShowNewWeek(next);
              if (next) {
                setShowAddRecipe(false);
                if (!weekStartDate) setWeekStartDate(mondayOfThisWeek());
              }
            }}
            className="rounded-full border border-dashed border-border-strong px-4 py-2 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-foreground"
          >
            {showNewWeek ? "✕ Cancel" : "+ New week"}
          </button>
        </div>

        {selectedPlan && (
          <button
            onClick={() => {
              setShowAddRecipe((v) => !v);
              if (!showAddRecipe) setShowNewWeek(false);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-2 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover"
          >
            <span>{showAddRecipe ? "✕ Close" : "+ Add Recipe"}</span>
          </button>
        )}
      </div>

      {/* Create New Week Form */}
      {showNewWeek && (
        <form
          onSubmit={handleCreatePlan}
          className="mb-6 flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <label
              htmlFor="new-week-date"
              className="text-xs font-semibold uppercase tracking-wider text-muted"
            >
              Start Date for New Week
            </label>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="new-week-date"
              type="date"
              value={weekStartDate}
              onChange={(e) => setWeekStartDate(e.target.value)}
              className="flex-1 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
              required
            />
            <button
              type="submit"
              disabled={createLoading}
              className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {createLoading ? "Creating…" : "Create Week"}
            </button>
          </div>
          {createError && <p className="text-sm font-medium text-danger">{createError}</p>}
        </form>
      )}

      {/* Expandable Add Recipe Form */}
      {selectedPlan && showAddRecipe && (
        <div className="mb-6 rounded-2xl border border-border bg-card p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              Add a recipe to Week of {formatWeek(selectedPlan.week_start_date)}
            </h2>
            <button
              type="button"
              onClick={() => setShowAddRecipe(false)}
              className="rounded-full px-2.5 py-1 text-xs font-medium text-muted hover:bg-surface-subtle hover:text-foreground"
            >
              ✕ Close
            </button>
          </div>

          <div className="mb-4 flex gap-1 rounded-full bg-surface-subtle p-1 text-sm">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`flex-1 rounded-full px-3 py-1.5 font-medium transition-all ${
                  mode === m.id
                    ? "bg-accent text-accent-foreground shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAddRecipe} className="flex flex-col gap-3 sm:flex-row">
            {mode === "url" && (
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/some-recipe"
                type="url"
                className="flex-1 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            )}
            {mode === "text" && (
              <input
                value={dishText}
                onChange={(e) => setDishText(e.target.value)}
                placeholder="e.g. paneer tikka masala, pad thai, margherita pizza"
                className="flex-1 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            )}
            {mode === "existing" && (
              <select
                value={recipeId}
                onChange={(e) => setRecipeId(e.target.value)}
                className="flex-1 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              >
                <option value="" disabled>
                  Select a saved recipe…
                </option>
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="submit"
              disabled={addLoading}
              className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {addLoading ? "Adding…" : "Add to Plan"}
            </button>
          </form>
          {addError && <p className="mt-2.5 text-sm font-medium text-danger">{addError}</p>}
        </div>
      )}

      {/* Loading Skeleton */}
      {mealPlans === null && (
        <div className="animate-pulse space-y-4">
          <div className="h-44 rounded-2xl border border-border bg-card p-5" />
          <div className="h-12 rounded-2xl border border-border bg-card" />
        </div>
      )}

      {/* Active Plan Content */}
      {selectedPlan && (
        <div className="space-y-5">
          {/* Planned Recipes Card */}
          <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h2 className="text-base font-semibold text-foreground">This week&apos;s recipes</h2>
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                {selectedPlan.meal_plan_recipes.length}{" "}
                {selectedPlan.meal_plan_recipes.length === 1 ? "dish" : "dishes"}
              </span>
            </div>

            {selectedPlan.meal_plan_recipes.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-muted">
                  No recipes planned for this week yet. Tap{" "}
                  <button
                    type="button"
                    onClick={() => setShowAddRecipe(true)}
                    className="font-semibold text-accent hover:underline"
                  >
                    + Add Recipe
                  </button>{" "}
                  to get started.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {selectedPlan.meal_plan_recipes.map((mpr) => (
                  <li
                    key={mpr.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-subtle/50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Link
                        href={`/recipes/${mpr.recipes.id}`}
                        className="truncate text-sm font-medium text-foreground hover:text-accent hover:underline"
                      >
                        {mpr.recipes.title}
                      </Link>
                      {mpr.recipes.recipe_ingredients && (
                        <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-xs text-muted">
                          {mpr.recipes.recipe_ingredients.length} ingredients
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => handleDeleteRecipe(mpr.id)}
                      disabled={deletingRecipeId === mpr.id}
                      title="Remove from meal plan"
                      className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                    >
                      {deletingRecipeId === mpr.id ? (
                        <span className="px-1 text-xs font-medium">…</span>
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
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Combined Shopping List Trigger */}
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              onClick={handleShoppingList}
              disabled={listLoading || selectedPlan.meal_plan_recipes.length === 0}
              className="flex-1 rounded-2xl border border-border bg-card px-5 py-3.5 text-sm font-semibold text-foreground shadow-xs transition-all hover:border-accent/40 hover:bg-surface-subtle disabled:opacity-50"
            >
              {listLoading ? "Calculating missing items…" : "Calculate Combined Shopping List"}
            </button>
            {selectedPlan.meal_plan_recipes.length > 0 && (
              <Link
                href="/shopping-trip"
                className="inline-flex items-center justify-center rounded-2xl bg-accent-soft px-5 py-3.5 text-sm font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                Open Shopping Trip →
              </Link>
            )}
          </div>

          {/* Calculated Shopping List Results */}
          {shoppingList && (
            <section className="overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-xs">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-foreground">Combined Shopping List</h2>
                <Link href="/shopping-trip" className="text-xs font-semibold text-accent hover:underline">
                  Check off in Shopping Trip →
                </Link>
              </div>
              {Object.keys(shoppingList).length === 0 ? (
                <div className="rounded-xl bg-accent-soft/60 p-4 text-center text-sm font-medium text-accent">
                  Everything needed for this week is already in stock!
                </div>
              ) : (
                <div className="space-y-5">
                  {Object.entries(shoppingList).map(([category, items]) => (
                    <div key={category}>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-accent">
                        {category}
                      </h3>
                      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-subtle/40">
                        {items.map((item, i) => (
                          <li
                            key={i}
                            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-foreground">{item.ingredient}</span>
                              {item.neededQuantity > 0 && (
                                <span className="font-mono text-xs text-muted">
                                  ({Number(item.neededQuantity.toFixed(2))} {item.unit ?? ""})
                                </span>
                              )}
                            </div>
                            <span className="rounded-full bg-card px-2.5 py-0.5 text-xs font-medium text-muted ring-1 ring-border">
                              {item.store ?? "Any store"}
                              {item.aisle ? ` · ${item.aisle}` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* No Meal Plans Yet */}
      {mealPlans !== null && !selectedPlan && mealPlans.length === 0 && !showNewWeek && (
        <div className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center">
          <p className="text-sm text-muted">
            No weeks planned yet — tap <strong className="text-foreground">+ New week</strong> above to start planning.
          </p>
        </div>
      )}
    </main>
  );
}
