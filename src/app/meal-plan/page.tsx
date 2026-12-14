"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RecipeModal } from "@/components/RecipeModal";
import { Select } from "@/components/Select";
import { TrashIcon } from "@/components/TrashIcon";
import { Toast, type ToastMessage } from "@/components/Toast";
import { LoadingMessages, LOADING_MESSAGES_OVERLAY_CLASSNAME as OVERLAY_CLASSNAME } from "@/components/LoadingMessages";

const MEAL_PLAN_LOADING_MESSAGES = [
  "Loading your meal plans…",
  "Fetching this week's recipes…",
  "Getting everything ready…",
];

const SHOPPING_LIST_LOADING_MESSAGES = [
  "Gathering this week's recipes…",
  "Matching ingredients to your catalog…",
  "Checking what's already in your pantry…",
  "Calculating your shopping list…",
];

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
  scale: number;
  // null = "Not added" to a shopping list yet (see handleShoppingList).
  added_to_list_at: string | null;
};

type MealPlan = {
  id: string;
  week_start_date: string;
  meal_plan_recipes: MealPlanRecipe[];
};

type ShoppingListItem = {
  ingredient: string;
  unit: string | null;
  store: "Walmart" | "HEB" | "Costco" | "Trader Joe's" | null;
  aisle: string | null;
  price: number | null;
  inCatalog: boolean;
  inInventory: boolean;
};

type Mode = "text" | "url" | "existing";

const MODES: { id: Mode; label: string }[] = [
  { id: "text", label: "Describe a dish" },
  { id: "url", label: "Paste a URL" },
  { id: "existing", label: "Pick saved" },
];

// Builds the date string from local year/month/day components rather than
// `.toISOString()`, which converts to UTC first - for anyone west of UTC,
// that silently rolls an evening/night "now" onto the next calendar day
// (e.g. Monday 9pm EST is already Tuesday 2am UTC), prefilling "New week"
// with the wrong Monday.
function mondayOfThisWeek(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diff);
  const year = monday.getFullYear();
  const month = String(monday.getMonth() + 1).padStart(2, "0");
  const date = String(monday.getDate()).padStart(2, "0");
  return `${year}-${month}-${date}`;
}

function formatWeek(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function MealPlanPage() {
  const router = useRouter();
  const [mealPlans, setMealPlans] = useState<MealPlan[] | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [weekStartDate, setWeekStartDate] = useState("");
  const [showNewWeek, setShowNewWeek] = useState(false);
  const [showAddRecipe, setShowAddRecipe] = useState(false);
  const addInputRef = useRef<HTMLInputElement>(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState("");
  const [mode, setMode] = useState<Mode>("text");
  const [url, setUrl] = useState("");
  const [recipeId, setRecipeId] = useState("");
  const [dishText, setDishText] = useState("");
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState("");
  const [deletingRecipeId, setDeletingRecipeId] = useState<string | null>(null);
  const [togglingRecipeId, setTogglingRecipeId] = useState<string | null>(null);
  const [confirmDeleteRecipeId, setConfirmDeleteRecipeId] = useState<string | null>(null);
  const [activeRecipeModalId, setActiveRecipeModalId] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listMessage, setListMessage] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [confirmDeletePlan, setConfirmDeletePlan] = useState(false);
  const [deletingPlan, setDeletingPlan] = useState(false);
  const [copyingPlan, setCopyingPlan] = useState(false);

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
  const notAddedCount =
    selectedPlan?.meal_plan_recipes.filter((mpr) => !mpr.added_to_list_at).length ?? 0;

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
      setSelectedPlanId(data.mealPlan.id);
      setShowNewWeek(false);
      setToast({ type: "success", text: "New week created." });
      await loadMealPlans();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : "Failed to create meal plan");
    } finally {
      setCreateLoading(false);
    }
  }

  // Deletes the whole selected week (cascades to its recipes). Previously
  // there was no way to remove a week at all, so an accidental or
  // duplicate one could never be cleaned up.
  async function handleDeletePlan() {
    if (!selectedPlanId) return;
    setDeletingPlan(true);
    try {
      const res = await fetch(`/api/meal-plans/${selectedPlanId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setToast({ type: "error", text: data?.error ?? "Failed to delete this week." });
        return;
      }
      setSelectedPlanId(null);
      setToast({ type: "success", text: "Week deleted." });
      await loadMealPlans();
    } finally {
      setDeletingPlan(false);
      setConfirmDeletePlan(false);
    }
  }

  // Copies the selected week's recipes (and each one's scale) onto a new
  // plan 7 days later - a one-click "repeat this week" for recurring
  // rotations instead of re-adding every recipe by hand.
  async function handleCopyToNextWeek() {
    if (!selectedPlanId) return;
    setCopyingPlan(true);
    try {
      const res = await fetch(`/api/meal-plans/${selectedPlanId}/duplicate`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: data.error ?? "Failed to copy this week." });
        return;
      }
      setSelectedPlanId(data.mealPlan.id);
      setToast({ type: "success", text: "Copied to next week." });
      await loadMealPlans();
    } finally {
      setCopyingPlan(false);
    }
  }

  async function handleAddRecipe(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlanId) return;
    if (mode === "text" && !dishText.trim()) return;
    if (mode === "url" && !url.trim()) return;
    setAddError("");
    setAddLoading(true);

    const body =
      mode === "url" ? { url: url.trim() } : mode === "text" ? { dishText: dishText.trim() } : { recipeId };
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
    // The panel stays open so the next dish can be typed straight away
    // (dishes are usually added one after another); ✕ Close still hides it.
    addInputRef.current?.focus();
    setToast({ type: "success", text: "Recipe added to this week's plan." });
    void loadMealPlans();
    void loadRecipes();
  }

  // Puts an "Added" dish back to "Not added", so the next Calculate
  // includes it again.
  async function handleMarkNotAdded(mealPlanRecipeId: string) {
    if (!selectedPlanId) return;
    setTogglingRecipeId(mealPlanRecipeId);
    try {
      const res = await fetch(`/api/meal-plans/${selectedPlanId}/recipes`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealPlanRecipeId, addedToList: false }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setToast({ type: "error", text: data?.error ?? "Failed to update this dish." });
        return;
      }
      setMealPlans((prev) =>
        prev
          ? prev.map((plan) =>
              plan.id !== selectedPlanId
                ? plan
                : {
                    ...plan,
                    meal_plan_recipes: plan.meal_plan_recipes.map((r) =>
                      r.id === mealPlanRecipeId ? { ...r, added_to_list_at: null } : r,
                    ),
                  },
            )
          : null,
      );
    } finally {
      setTogglingRecipeId(null);
    }
  }

  async function handleDeleteRecipe(mealPlanRecipeId: string) {
    if (!selectedPlanId) return;
    setDeletingRecipeId(mealPlanRecipeId);
    setConfirmDeleteRecipeId(null);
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
      }
    } catch (err) {
      console.error("Failed to delete recipe from meal plan", err);
    } finally {
      setDeletingRecipeId(null);
    }
  }

  // Computes the combined shortfall across every recipe on the selected
  // week (same endpoint Shopping Trip itself reads), then upserts every
  // ingredient still needed into the Products catalog so it shows up there
  // and resolves to a priced/aisle-tagged catalog entry the next time
  // Shopping Trip or Inventory looks it up - this button is the one place
  // that writes to Products, Shopping Trip only ever reads/computes.
  // Only the dishes still marked "Not added" go on this list: they're all
  // marked added first, and the shopping-list route then covers just that
  // batch. With nothing left to add, the button simply opens Shopping Trip.
  async function handleShoppingList() {
    if (!selectedPlanId) return;
    if (notAddedCount === 0) {
      router.push(`/shopping-trip?planId=${selectedPlanId}`);
      return;
    }
    setListLoading(true);
    setListMessage(null);
    try {
      const markRes = await fetch(`/api/meal-plans/${selectedPlanId}/shopping-list`, {
        method: "POST",
      });
      if (!markRes.ok) {
        const data = await markRes.json().catch(() => null);
        setListMessage({ type: "error", text: data?.error ?? "Failed to calculate shopping list" });
        return;
      }
      void loadMealPlans();
      const res = await fetch(`/api/meal-plans/${selectedPlanId}/shopping-list`);
      const data = await res.json();
      if (!res.ok) {
        setListMessage({ type: "error", text: data.error ?? "Failed to calculate shopping list" });
        return;
      }
      const grouped: Record<string, ShoppingListItem[]> = data.groupedByDish ?? {};
      const allItems = Object.values(grouped).flat();
      const missing = allItems.filter((item) => !item.inInventory);

      await Promise.all(
        missing
          .filter((item) => !item.inCatalog)
          .map((item) =>
            fetch("/api/products/resolve", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: item.ingredient,
                store: item.store ?? "Walmart",
                price: item.price,
                aisle: item.aisle,
              }),
            }),
          ),
      );

      const dishes = `${notAddedCount} dish${notAddedCount === 1 ? "" : "es"}`;
      const text =
        missing.length === 0
          ? `Everything needed for ${dishes} is already in stock!`
          : `${missing.length} missing ingredient${missing.length === 1 ? "" : "s"} for ${dishes} added to All Products and ready in Shopping Trip.`;
      router.push(`/shopping-trip?planId=${selectedPlanId}&toast=${encodeURIComponent(text)}`);
    } catch (err) {
      setListMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to calculate shopping list",
      });
    } finally {
      setListLoading(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header */}
      <div className="mb-6">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">Meal Plan</h1>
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
              onClick={() => setSelectedPlanId(p.id)}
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
          {selectedPlan && selectedPlan.meal_plan_recipes.length > 0 && (
            <button
              onClick={handleCopyToNextWeek}
              disabled={copyingPlan}
              title="Copy this week's recipes onto next week"
              className="rounded-full border border-dashed border-border-strong px-4 py-2 text-sm font-medium text-muted transition-colors hover:border-accent hover:text-foreground disabled:opacity-50"
            >
              {copyingPlan ? "Copying…" : "⧉ Copy to next week"}
            </button>
          )}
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
                ref={addInputRef}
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
                ref={addInputRef}
                placeholder="e.g. paneer tikka masala, pad thai, margherita pizza"
                className="flex-1 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            )}
            {mode === "existing" && (() => {
              // Exclude recipes already on this plan - without this the
              // dropdown actively invites double-adding the same recipe
              // (its ingredient quantities would double-count in the
              // shopping list).
              const alreadyPlannedIds = new Set(
                selectedPlan?.meal_plan_recipes.map((mpr) => mpr.recipes.id) ?? [],
              );
              const available = recipes.filter((r) => !alreadyPlannedIds.has(r.id));
              return (
                <Select
                  className="flex-1"
                  value={recipeId}
                  onChange={(e) => setRecipeId(e.target.value)}
                  required
                >
                  <option value="" disabled>
                    {available.length === 0 ? "All saved recipes are already on this week" : "Select a saved recipe…"}
                  </option>
                  {available.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </Select>
              );
            })()}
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
        <div className="relative">
          <div className="pointer-events-none animate-pulse space-y-4 opacity-40 blur-[1px]">
            <div className="h-44 rounded-2xl border border-border bg-card p-5" />
            <div className="h-12 rounded-2xl border border-border bg-card" />
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <LoadingMessages messages={MEAL_PLAN_LOADING_MESSAGES} className={OVERLAY_CLASSNAME} />
          </div>
        </div>
      )}

      {/* Active Plan Content */}
      {selectedPlan && (
        <div className="relative space-y-5">
          <div
            className={`space-y-5 ${listLoading ? "pointer-events-none opacity-40 blur-[1px]" : ""}`}
          >
          {/* Planned Recipes Card */}
          <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <h2 className="text-base font-semibold text-foreground">This week&apos;s recipes</h2>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                  {selectedPlan.meal_plan_recipes.length}{" "}
                  {selectedPlan.meal_plan_recipes.length === 1 ? "dish" : "dishes"}
                </span>
                {confirmDeletePlan ? (
                  <span className="flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={handleDeletePlan}
                      disabled={deletingPlan}
                      className="font-semibold text-danger hover:underline disabled:opacity-50"
                    >
                      {deletingPlan ? "Deleting…" : "Confirm delete week"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePlan(false)}
                      className="text-muted hover:text-foreground"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePlan(true)}
                    title="Delete this entire week"
                    className="rounded-lg p-1 text-muted/60 transition-colors hover:bg-danger-soft hover:text-danger"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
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
                    <div className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2.5">
                      <button
                        type="button"
                        onClick={() => setActiveRecipeModalId(mpr.recipes.id)}
                        className="max-w-full truncate text-left text-sm font-medium text-foreground hover:text-accent hover:underline cursor-pointer"
                      >
                        {mpr.recipes.title}
                      </button>
                      <div className="flex items-center gap-1.5 sm:gap-2.5">
                      {mpr.recipes.recipe_ingredients && (
                        <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-xs text-muted">
                          {mpr.recipes.recipe_ingredients.length} ingredients
                        </span>
                      )}
                      {mpr.added_to_list_at ? (
                        <button
                          type="button"
                          onClick={() => handleMarkNotAdded(mpr.id)}
                          disabled={togglingRecipeId === mpr.id}
                          title="Already on a shopping list. Tap to mark as not added, so the next list includes it again."
                          className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent transition-opacity hover:opacity-80 disabled:opacity-50"
                        >
                          Added
                        </button>
                      ) : (
                        <span
                          title="Not on a shopping list yet. The next Calculate Combined Shopping List includes it."
                          className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning"
                        >
                          Not added
                        </span>
                      )}
                      </div>
                    </div>
                    {confirmDeleteRecipeId === mpr.id ? (
                      <span className="flex shrink-0 items-center gap-1.5">
                        <button
                          onClick={() => handleDeleteRecipe(mpr.id)}
                          disabled={deletingRecipeId === mpr.id}
                          className="rounded-lg bg-danger px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-danger/80 disabled:opacity-50"
                        >
                          {deletingRecipeId === mpr.id ? "…" : "Remove"}
                        </button>
                        <button
                          onClick={() => setConfirmDeleteRecipeId(null)}
                          className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:bg-surface-subtle"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteRecipeId(mpr.id)}
                        title="Remove from meal plan"
                        className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    )}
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
              className="flex-1 rounded-2xl bg-accent px-5 py-3.5 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover disabled:opacity-50"
            >
              {listLoading
                ? "Calculating missing items…"
                : notAddedCount > 0
                  ? <>Calculate Combined Shopping List<span className="hidden sm:inline"> ({notAddedCount} not added)</span></>
                  : "All dishes added · Open Shopping Trip"}
            </button>
          </div>
          </div>

          {listLoading && (
            <div className="absolute inset-0 flex items-center justify-center">
              <LoadingMessages messages={SHOPPING_LIST_LOADING_MESSAGES} className={OVERLAY_CLASSNAME} />
            </div>
          )}

          {listMessage && listMessage.type === "error" && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
              <span>{listMessage.text}</span>
              <button
                onClick={() => setListMessage(null)}
                className="text-xs text-current/70 hover:text-current"
                aria-label="Dismiss"
                title="Dismiss message"
              >
                ✕
              </button>
            </div>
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
      {/* Recipe Details Modal Window */}
      <RecipeModal
        recipeId={activeRecipeModalId}
        onClose={() => setActiveRecipeModalId(null)}
        showCookButton={false}
      />
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </main>
  );
}
