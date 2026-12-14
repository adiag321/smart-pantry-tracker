"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RecipeModal } from "@/components/RecipeModal";
import {
  InventoryIcon,
  MealPlanIcon,
  ShoppingTripIcon,
  RecipesIcon,
  ProductsIcon,
  ScanIcon,
} from "@/components/NavIcons";
import { toTitleCase } from "@/lib/format/titleCase";
import { suggestCategory } from "@/lib/inventory/productCategories";
import { planCoversToday } from "@/lib/mealPlans/planCoversToday";

type MissingIngredient = {
  ingredient: string;
  required: number;
  available: number;
  unit: string | null;
};

type RecipeMatch = {
  recipe: { id: string; title: string };
  missing: MissingIngredient[];
  ingredients: string[];
};

type ReadyToCook = { ready: RecipeMatch[]; almost: RecipeMatch[] };

// Seasonings, oils and water appear in nearly every recipe, so the cards only
// surface the ingredients that actually define a dish. The N/M "on hand" count
// still accounts for every ingredient, staples included.
const STAPLE_CATEGORIES = new Set(["Spices & Masalas", "Oils & Vinegars"]);

function isKitchenStaple(ingredient: string): boolean {
  if (STAPLE_CATEGORIES.has(suggestCategory(ingredient))) return true;
  // Checked by name as well: "Oil Or Ghee" is classified as dairy by the
  // categorizer, so the category alone would keep it on the card.
  return /\b(salt|water|ice|sugar|oil|ghee)\b/i.test(ingredient);
}

type FilterTab = "all" | "ready" | "almost";

type BadgeKey = "inventory" | "mealPlan" | "shoppingTrip" | "recipes" | "catalog" | "scan";

type CookedEntry = { id: string; cookedAt: string; recipeId: string; recipeTitle: string };

type SpendSummary = { total: number; count: number };

type MealPlanSummary = { id: string; week_start_date: string; meal_plan_recipes?: unknown[] };

const QUICK_LINKS = [
  { href: "/pantry", label: "Inventory", description: "See everything on hand", badgeKey: "inventory" as const, Icon: InventoryIcon },
  { href: "/meal-plan", label: "Meal Plan", description: "Plan the week ahead", badgeKey: "mealPlan" as const, Icon: MealPlanIcon },
  { href: "/shopping-trip", label: "Shopping Trip", description: "Aisle-sorted list", badgeKey: "shoppingTrip" as const, Icon: ShoppingTripIcon },
  { href: "/recipes", label: "Recipes", description: "Browse your collection", badgeKey: "recipes" as const, Icon: RecipesIcon },
  { href: "/catalog", label: "All Products", description: "Full catalog & pricing", badgeKey: "catalog" as const, Icon: ProductsIcon },
  { href: "/scan", label: "Scan Receipt", description: "Log a receipt or barcode", badgeKey: "scan" as const, Icon: ScanIcon },
];

export default function HomePage() {
  const [readyToCook, setReadyToCook] = useState<ReadyToCook | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeRecipeModalId, setActiveRecipeModalId] = useState<string | null>(null);

  const [inventoryCount, setInventoryCount] = useState<number | null>(null);
  const [mealPlanCount, setMealPlanCount] = useState<number | null>(null);
  const [shoppingTripNeeded, setShoppingTripNeeded] = useState<number | null>(null);
  const [recipeCount, setRecipeCount] = useState<number | null>(null);
  const [productCount, setProductCount] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");

  const [addPending, setAddPending] = useState<Record<string, boolean>>({});
  const [addedIngredients, setAddedIngredients] = useState<Set<string>>(new Set());

  const [weekSpend, setWeekSpend] = useState<SpendSummary | null>(null);

  const [recentlyCooked, setRecentlyCooked] = useState<CookedEntry[]>([]);

  const fetchReadyToCook = useCallback(() => {
    fetch("/api/recipes/ready-to-cook")
      .then((res) => res.json())
      .then((data) => {
        if (!data.error) {
          setReadyToCook({ ready: data.ready ?? [], almost: data.almost ?? [] });
        }
      })
      .catch(() => {
        // Non-critical widget - leave hidden on failure
      })
      .finally(() => setLoading(false));
  }, []);

  const fetchActivity = useCallback(() => {
    fetch("/api/budget/summary")
      .then((res) => res.json())
      .then((data) => setWeekSpend(data.last7Days ?? null))
      .catch(() => {});

    fetch("/api/recipes/recently-cooked")
      .then((res) => res.json())
      .then((data) => {
        const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const entries: CookedEntry[] = data.entries ?? [];
        setRecentlyCooked(entries.filter((e) => new Date(e.cookedAt).getTime() >= sevenDaysAgo));
      })
      .catch(() => {});
  }, []);

  // Hero numbers + dock badges - each independent of the others, so one slow
  // or failing fetch doesn't block the rest of the page.
  const fetchCounts = useCallback(() => {
    fetch("/api/pantry")
      .then((res) => res.json())
      .then((data) => {
        const batches: { product_id: string }[] = data.batches ?? [];
        setInventoryCount(new Set(batches.map((b) => b.product_id)).size);
      })
      .catch(() => {});

    fetch("/api/recipes")
      .then((res) => res.json())
      .then((data) => setRecipeCount((data.recipes ?? []).length))
      .catch(() => {});

    fetch("/api/products")
      .then((res) => res.json())
      .then((data) => setProductCount((data.products ?? []).length))
      .catch(() => {});

    fetch("/api/meal-plans")
      .then((res) => res.json())
      .then((data) => {
        const plans: MealPlanSummary[] = data.mealPlans ?? [];
        // Dishes in this week's plan (the plan whose 7 days cover today),
        // not the number of weekly plans ever created.
        const thisWeek = plans.find((p) => planCoversToday(p.week_start_date));
        setMealPlanCount(thisWeek?.meal_plan_recipes?.length ?? 0);
        if (plans.length === 0) {
          setShoppingTripNeeded(0);
          return;
        }
        return fetch(`/api/meal-plans/${plans[0].id}/shopping-list`)
          .then((res) => res.json())
          .then((listData) => setShoppingTripNeeded(listData.meta?.neededToBuy ?? 0));
      })
      .catch(() => {});
  }, []);

  // Everything on this page is derived from inventory, so a quick-add here,
  // a cook from the recipe modal, or a change in another tab (the
  // localStorage "inventory-updated" key the other pages write) refreshes
  // all of it - not only the What to Cook list.
  useEffect(() => {
    const refreshAll = () => {
      fetchReadyToCook();
      fetchActivity();
      fetchCounts();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "inventory-updated") refreshAll();
    };
    refreshAll();
    window.addEventListener("inventory-updated", refreshAll);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("inventory-updated", refreshAll);
      window.removeEventListener("storage", onStorage);
    };
  }, [fetchReadyToCook, fetchActivity, fetchCounts]);

  async function handleQuickAddToInventory(item: MissingIngredient) {
    const key = item.ingredient;
    setAddPending((prev) => ({ ...prev, [key]: true }));
    const shortfall = Math.max(item.required - item.available, 1);

    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: toTitleCase(item.ingredient),
        store: "Walmart",
        quantity: shortfall,
        unit: item.unit || "item",
      }),
    });

    setAddPending((prev) => ({ ...prev, [key]: false }));
    if (res.ok) {
      setAddedIngredients((prev) => new Set(prev).add(key));
      window.dispatchEvent(new Event("inventory-updated"));
    }
  }

  const readyCount = readyToCook?.ready.length ?? 0;
  const almostCount = readyToCook?.almost.length ?? 0;
  const totalCount = readyCount + almostCount;

  const filteredSorted = useMemo(() => {
    if (!readyToCook) return [];
    const query = search.trim().toLowerCase();

    const matches: (RecipeMatch & { isReady: boolean })[] = [
      ...readyToCook.ready.map((m) => ({ ...m, isReady: true })),
      ...readyToCook.almost.map((m) => ({ ...m, isReady: false })),
    ];

    // The tab decides which dishes count as matches, the search looks at the
    // dish name and its ingredients, and the result is always ordered fewest
    // missing first, then alphabetically.
    return matches
      .filter((m) => {
        if (activeTab === "ready" && !m.isReady) return false;
        if (activeTab === "almost" && m.isReady) return false;
        if (!query) return true;
        return (
          m.recipe.title.toLowerCase().includes(query) ||
          m.ingredients.some((i) => i.toLowerCase().includes(query))
        );
      })
      .sort((a, b) =>
        a.missing.length !== b.missing.length
          ? a.missing.length - b.missing.length
          : a.recipe.title.localeCompare(b.recipe.title),
      );
  }, [readyToCook, activeTab, search]);

  // Badges carry live counts only - a destination with nothing to count (Scan)
  // shows none rather than a decorative label.
  function badgeFor(key: BadgeKey): string | null {
    const badges: Record<BadgeKey, string | null> = {
      inventory: inventoryCount != null ? `${inventoryCount} items` : null,
      mealPlan: mealPlanCount != null ? `${mealPlanCount} this week` : null,
      shoppingTrip: shoppingTripNeeded != null ? `${shoppingTripNeeded} needed` : null,
      recipes: recipeCount != null ? `${recipeCount} saved` : null,
      catalog: productCount != null ? `${productCount} products` : null,
      scan: null,
    };
    return badges[key];
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Hero - welcome copy with the three headline numbers alongside */}
      <section className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Welcome back
          </h1>
          <p className="text-sm text-muted">
            Here&apos;s what you can cook right now with what&apos;s already in your kitchen.
          </p>
        </div>

        {/* Headline numbers - sit to the right of the greeting on wide screens */}
        <div className="grid shrink-0 grid-cols-3 gap-2 sm:gap-3">
          <Link
            href="/pantry"
            className="group flex flex-col justify-between gap-1 rounded-2xl border border-border bg-card px-3 py-3 shadow-xs transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-sm sm:px-4 sm:py-3.5"
          >
            <span className="text-[10px] font-semibold uppercase leading-tight tracking-wider text-muted sm:text-[11px]">
              In stock
            </span>
            <span className="font-serif text-[26px] font-semibold leading-none text-foreground transition-colors group-hover:text-accent sm:text-3xl">
              {inventoryCount ?? "…"}
            </span>
            <span className="text-[11px] text-muted sm:text-xs">
              {inventoryCount === 1 ? "item" : "items"}
            </span>
          </Link>

          <button
            type="button"
            onClick={() =>
              document.getElementById("what-to-cook")?.scrollIntoView({ behavior: "smooth" })
            }
            className="group flex flex-col justify-between gap-1 rounded-2xl border border-accent/25 bg-accent-soft/30 px-3 py-3 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-sm sm:px-4 sm:py-3.5"
          >
            <span className="text-[10px] font-semibold uppercase leading-tight tracking-wider text-accent/80 sm:text-[11px]">
              Ready to cook
            </span>
            <span className="font-serif text-[26px] font-semibold leading-none text-accent sm:text-3xl">
              {readyCount}
            </span>
            <span className="text-[11px] text-muted sm:text-xs">
              {readyCount === 1 ? "dish to cook" : "dishes to cook"}
            </span>
          </button>

          <div className="flex flex-col justify-between gap-1 rounded-2xl border border-border bg-card px-3 py-3 shadow-xs sm:px-4 sm:py-3.5">
            <span className="text-[10px] font-semibold uppercase leading-tight tracking-wider text-muted sm:text-[11px]">
              {/* Full label wraps to two lines in a ~110px phone card and
                  knocks the number out of line with its neighbours. */}
              <span className="sm:hidden">Spent · 7d</span>
              <span className="hidden sm:inline">Spent this week</span>
            </span>
            <span className="font-serif text-[26px] font-semibold leading-none text-foreground sm:text-3xl">
              {weekSpend ? `$${weekSpend.total.toFixed(2)}` : "…"}
            </span>
            <span className="text-[11px] text-muted sm:text-xs">
              {weekSpend
                ? weekSpend.count === 0
                  ? "no purchases"
                  : `${weekSpend.count} purchase${weekSpend.count === 1 ? "" : "s"}`
                : " "}
            </span>
          </div>
        </div>
      </section>

      {/* Jump To Workspace dock */}
      <section className="mb-9 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-[0.09em] text-muted">Jump To Workspace</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          {QUICK_LINKS.map(({ href, label, description, badgeKey, Icon }) => {
            const badge = badgeFor(badgeKey);
            return (
              <Link
                key={href}
                href={href}
                className="group flex flex-col justify-between rounded-2xl border border-border bg-card p-3.5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-sm sm:p-4"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent transition-colors group-hover:bg-accent group-hover:text-accent-foreground sm:h-9 sm:w-9">
                    <Icon className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                  </span>
                  {badge && (
                    <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-semibold text-muted sm:text-[11px]">
                      {badge}
                    </span>
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground transition-colors group-hover:text-accent sm:text-[15px]">
                    {label}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted sm:text-xs">{description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recently Cooked - cook_log entries from the last 7 days */}
      {recentlyCooked.length > 0 && (
        <section className="mb-9 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-[0.09em] text-muted">Cooked This Week</h2>
          <div className="flex flex-wrap gap-2.5">
            {recentlyCooked.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setActiveRecipeModalId(entry.recipeId)}
                className="group inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-xs transition-all hover:border-accent/40 hover:shadow-sm"
              >
                <span className="text-sm font-semibold text-foreground">{entry.recipeTitle}</span>
                <span className="text-xs font-semibold text-accent transition-opacity md:opacity-0 md:group-hover:opacity-100">
                  Cook again →
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Search - filters the What to Cook list below */}
      <div className="relative mb-6 w-full">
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
          placeholder="Search dishes or ingredients…"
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

      {/* What to Cook */}
      <section id="what-to-cook" className="scroll-mt-20 space-y-5">
        <div className="flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <h2 className="font-serif text-2xl font-semibold text-foreground sm:text-[26px]">
              What to Cook
            </h2>
            <p className="text-xs text-muted sm:text-sm">
              Prioritized by ingredients currently in your kitchen.
            </p>
          </div>

          <div
            role="tablist"
            className="grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-border bg-surface-subtle p-1 md:inline-grid md:w-auto"
          >
            {([
              ["all", "All Matches", totalCount],
              ["ready", "Ready to Cook", readyCount],
              ["almost", "Almost There", almostCount],
            ] as const).map(([tab, label, count]) => (
              <button
                key={tab}
                role="tab"
                onClick={() => setActiveTab(tab)}
                className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-3.5 py-2.5 text-xs sm:py-1.5 font-semibold transition-all sm:text-sm ${
                  activeTab === tab
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {label}
                <span className="text-xs opacity-75">({count})</span>
              </button>
            ))}
          </div>
        </div>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-2xl border border-border bg-card shadow-xs" />
            ))}
          </div>
        )}

        {!loading && filteredSorted.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center">
            <h3 className="font-serif text-lg font-semibold text-foreground">No matching recipes found</h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">
              Try clearing your search filter or switching tabs to view all pantry-matched dishes.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setActiveTab("all");
              }}
              className="mt-4 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover"
            >
              Reset Filters
            </button>
          </div>
        )}

        {/* What to Cook cards - one card per dish on every tab. Cards list the
            key ingredients only (seasonings and oils are filtered out) but the
            "N/M on hand" count still reflects every ingredient. */}
        {!loading && filteredSorted.length > 0 && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredSorted.map((m) => {
              const totalIngredients = m.ingredients.length;
              const inStockCount = totalIngredients - m.missing.length;
              const missingLabel =
                m.missing.length === 1 ? "Missing 1 item" : `Missing ${m.missing.length} items`;

              const missingNames = new Set(m.missing.map((item) => item.ingredient));
              const onHand = m.ingredients.filter((ing) => !missingNames.has(ing));
              const keyOnHand = onHand.filter((ing) => !isKitchenStaple(ing));
              const visibleOnHand = keyOnHand.length > 0 ? keyOnHand : onHand;

              return (
                <article
                  key={m.recipe.id}
                  className={`flex flex-col justify-between rounded-2xl border p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-sm ${
                    m.isReady
                      ? "border-accent/30 bg-accent-soft/15 hover:border-accent/50"
                      : "border-border bg-card hover:border-warning/40"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      {m.isReady ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          Ready to Cook
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/25 bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning">
                          <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                          {missingLabel}
                        </span>
                      )}
                      <span className="shrink-0 text-xs font-medium text-muted">
                        {inStockCount}/{totalIngredients} on hand
                      </span>
                    </div>

                    <h3 className="font-serif text-xl font-semibold leading-snug text-foreground">
                      {m.recipe.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {visibleOnHand.map((ing) => (
                        <span
                          key={ing}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground"
                        >
                          <span className="text-[10px] text-accent">✓</span> {toTitleCase(ing)}
                        </span>
                      ))}

                      {!m.isReady &&
                        m.missing.map((item) => {
                          const isAdded = addedIngredients.has(item.ingredient);
                          const isPending = addPending[item.ingredient];
                          return (
                            <button
                              key={item.ingredient}
                              type="button"
                              onClick={() => handleQuickAddToInventory(item)}
                              disabled={isAdded || isPending}
                              title={`Add ${toTitleCase(item.ingredient)} to inventory`}
                              aria-label={`Add ${toTitleCase(item.ingredient)} to inventory`}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold sm:px-2 sm:py-0.5 transition-all disabled:opacity-60 ${
                                isAdded
                                  ? "border-accent/30 bg-accent-soft text-accent"
                                  : "border-warning/40 bg-warning-soft text-warning hover:border-warning hover:shadow-sm"
                              }`}
                            >
                              {isAdded ? (
                                <span>✓ Added</span>
                              ) : (
                                <>
                                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-warning text-[12px] font-bold leading-none text-white">
                                    {isPending ? "…" : "+"}
                                  </span>
                                  {toTitleCase(item.ingredient)}
                                </>
                              )}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  <div className="mt-5 border-t border-border pt-4">
                    <button
                      type="button"
                      onClick={() => setActiveRecipeModalId(m.recipe.id)}
                      className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
                        m.isReady
                          ? "bg-accent text-accent-foreground hover:bg-accent-hover"
                          : "bg-surface-subtle text-foreground hover:bg-accent-soft hover:text-accent"
                      }`}
                    >
                      {m.isReady ? "Review & Cook" : "View Recipe"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <RecipeModal recipeId={activeRecipeModalId} onClose={() => setActiveRecipeModalId(null)} />
    </main>
  );
}
