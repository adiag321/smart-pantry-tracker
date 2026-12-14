"use client";

import { Suspense, useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toTitleCase } from "@/lib/format/titleCase";
import { Select } from "@/components/Select";
import { Toast, type ToastMessage } from "@/components/Toast";
import { LoadingMessages, LOADING_MESSAGES_OVERLAY_CLASSNAME as OVERLAY_CLASSNAME } from "@/components/LoadingMessages";

const SHOPPING_TRIP_LOADING_MESSAGES = [
  "Gathering this week's recipes…",
  "Matching ingredients to your catalog…",
  "Checking what's already in your pantry…",
  "Calculating your shopping list…",
];

type MealPlan = { id: string; week_start_date: string };

type ShoppingMeta = {
  totalRequiredIngredients: number;
  alreadyInInventory: number;
  neededToBuy: number;
};

type ShoppingItem = {
  ingredient: string;
  neededQuantity: number;
  unit: string | null;
  store: "Walmart" | "HEB" | "Costco" | "Trader Joe's" | null;
  aisle: string | null;
  price: number | null;
  category: string;
  totalRequired?: number;
  availableInInventory?: number;
  inInventory?: boolean;
  inCatalog?: boolean;
};

type ItemAction = "pantry" | "products";

function formatWeek(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Alternate grouping for actually walking the store: by store then aisle,
// instead of by dish. Reuses the same "category -> items" shape the
// by-dish render already works with, so no separate render path is
// needed - a group name that happens to match a dish title (unlikely for
// "Walmart · Aisle 12") just means groupRecipeIds lookups miss and no
// "See Recipe" link shows, which is the right behavior here anyway.
function groupByAisle(items: ShoppingItem[]): Record<string, ShoppingItem[]> {
  const sorted = [...items].sort((a, b) => {
    const storeCompare = (a.store ?? "").localeCompare(b.store ?? "");
    if (storeCompare !== 0) return storeCompare;
    return (a.aisle ?? "").localeCompare(b.aisle ?? "");
  });

  const groups: Record<string, ShoppingItem[]> = {};
  for (const item of sorted) {
    const key = `${item.store ?? "Unknown Store"} · ${item.aisle ? `Aisle ${item.aisle}` : "No aisle"}`;
    (groups[key] ??= []).push(item);
  }
  return groups;
}

function normalizeAndDedupeShoppingList(
  grouped: Record<string, ShoppingItem[]>,
): Record<string, ShoppingItem[]> {
  const result: Record<string, ShoppingItem[]> = {};

  for (const [category, items] of Object.entries(grouped)) {
    const map = new Map<string, ShoppingItem>();
    for (const item of items) {
      const formattedName = toTitleCase(item.ingredient);
      const key = `${formattedName.toLowerCase()}||${item.unit ?? ""}`;

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          ...item,
          ingredient: formattedName,
        });
      } else {
        existing.neededQuantity += item.neededQuantity;
        if (!existing.store && item.store) existing.store = item.store;
        if (!existing.aisle && item.aisle) existing.aisle = item.aisle;
        if (existing.price == null && item.price != null) existing.price = item.price;
        if (item.inInventory) existing.inInventory = true;
        if (item.inCatalog) existing.inCatalog = true;
      }
    }
    if (map.size > 0) {
      result[category] = [...map.values()];
    }
  }

  return result;
}

function ShoppingTripContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedPlanId = searchParams.get("planId");
  const toastParam = searchParams.get("toast");

  const [mealPlans, setMealPlans] = useState<MealPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(requestedPlanId);
  const [missingByCategory, setMissingByCategory] = useState<Record<string, ShoppingItem[]>>({});
  const [groupRecipeIds, setGroupRecipeIds] = useState<Record<string, string | null>>({});
  const [shoppingMeta, setShoppingMeta] = useState<ShoppingMeta | null>(null);
  const [toastMessage, setToastMessage] = useState<ToastMessage | null>(
    toastParam ? { type: "success", text: toastParam } : null,
  );

  // Strip the one-shot toast param from the URL right after reading it, so
  // refreshing or re-visiting this page doesn't replay the old message.
  useEffect(() => {
    if (!toastParam) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("toast");
    router.replace(`/shopping-trip${params.toString() ? `?${params.toString()}` : ""}`, {
      scroll: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [loadedPlanId, setLoadedPlanId] = useState<string | null>(null);
  const listLoading = Boolean(selectedPlanId) && loadedPlanId !== selectedPlanId;

  const [pending, setPending] = useState<Record<string, ItemAction | null>>({});
  const [done, setDone] = useState<Record<string, Set<ItemAction>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [addedProductId, setAddedProductId] = useState<Record<string, string>>({});

  const [hideStocked, setHideStocked] = useState(false);
  const [viewMode, setViewMode] = useState<"dish" | "aisle">("dish");

  useEffect(() => {
    let active = true;
    fetch("/api/meal-plans")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active || !ok) return;
        const plans = data.mealPlans ?? [];
        setMealPlans(plans);
        if (plans.length > 0) {
          setSelectedPlanId((prev) => prev ?? plans[0].id);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const applyShoppingList = useCallback(
    (planId: string, ok: boolean, data: Record<string, unknown>) => {
      setLoadedPlanId(planId);
      if (!ok) return;
      setMissingByCategory(
        normalizeAndDedupeShoppingList((data.groupedByDish ?? {}) as Record<string, ShoppingItem[]>),
      );
      setGroupRecipeIds((data.groupRecipeIds ?? {}) as Record<string, string | null>);
      setShoppingMeta((data.meta ?? null) as ShoppingMeta | null);
      setDone({});
      setErrors({});
    },
    [],
  );

  const requestShoppingList = (planId: string) =>
    fetch(`/api/meal-plans/${planId}/shopping-list`).then((res) =>
      res.json().then((data) => ({ ok: res.ok, data })),
    );

  // Refresh for the current plan (inventory changed, tab refocused, ...).
  const fetchShoppingList = useCallback(
    (planId: string) => {
      requestShoppingList(planId)
        .then(({ ok, data }) => applyShoppingList(planId, ok, data))
        .catch(() => {});
    },
    [applyShoppingList],
  );

  // Plan switched: ignore a slower response for a plan that's no longer
  // selected so it can't overwrite the newer list.
  useEffect(() => {
    if (!selectedPlanId) return;
    let active = true;
    requestShoppingList(selectedPlanId)
      .then(({ ok, data }) => {
        if (active) applyShoppingList(selectedPlanId, ok, data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedPlanId, applyShoppingList]);

  // Listen for real-time inventory and catalog updates/deletions across components & tabs
  useEffect(() => {
    function handleUpdate() {
      if (selectedPlanId) {
        fetchShoppingList(selectedPlanId);
      }
    }

    // Window event from the same tab (e.g. deleting from inventory or catalog)
    window.addEventListener("inventory-updated", handleUpdate);

    // Storage event for cross-tab updates
    function handleStorage(e: StorageEvent) {
      if (e.key === "inventory-updated") {
        handleUpdate();
      }
    }
    window.addEventListener("storage", handleStorage);

    // Also re-fetch on window focus when user switches back to this tab
    window.addEventListener("focus", handleUpdate);

    return () => {
      window.removeEventListener("inventory-updated", handleUpdate);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", handleUpdate);
    };
  }, [selectedPlanId, fetchShoppingList]);

  async function handleAddToProducts(item: ShoppingItem) {
    const formattedName = toTitleCase(item.ingredient);
    setPending((prev) => ({ ...prev, [formattedName]: "products" }));
    setErrors((prev) => ({ ...prev, [formattedName]: "" }));

    const res = await fetch("/api/products/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formattedName,
        store: item.store ?? "Walmart",
        price: item.price,
        aisle: item.aisle,
      }),
    });

    setPending((prev) => ({ ...prev, [formattedName]: null }));

    if (!res.ok) {
      const data = await res.json();
      setErrors((prev) => ({ ...prev, [formattedName]: data.error ?? "Failed to save" }));
      return;
    }

    setDone((prev) => {
      const next = new Set(prev[formattedName] ?? []);
      next.add("products");
      return { ...prev, [formattedName]: next };
    });
  }

  async function handleAddToPantry(item: ShoppingItem) {
    const formattedName = toTitleCase(item.ingredient);
    setPending((prev) => ({ ...prev, [formattedName]: "pantry" }));
    setErrors((prev) => ({ ...prev, [formattedName]: "" }));

    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formattedName,
        store: item.store ?? "Walmart",
        quantity: item.neededQuantity || 1,
        unit: item.unit || "item",
      }),
    });

    const data = await res.json();
    setPending((prev) => ({ ...prev, [formattedName]: null }));

    if (!res.ok) {
      setErrors((prev) => ({ ...prev, [formattedName]: data.error ?? "Failed to save" }));
      return;
    }

    if (data.batch?.product_id) {
      setAddedProductId((prev) => ({ ...prev, [formattedName]: data.batch.product_id }));
    }
    setDone((prev) => {
      const next = new Set(prev[formattedName] ?? []);
      next.add("pantry");
      // /api/inventory always upserts a matching products row (by name +
      // store) when logging a purchase, so stocking an item also means
      // it's now mapped into the catalog - reflect that immediately
      // instead of waiting on the next shopping-list refetch.
      next.add("products");
      return { ...prev, [formattedName]: next };
    });
  }

  // Lets the user undo their own "+ Inventory" click from earlier in this
  // session - only offered when the item had zero prior stock
  // (availableInInventory falsy), since DELETE /api/inventory/[productId]
  // clears every batch for that product, not just the one just added; if
  // some stock already existed before this click, undoing here would wipe
  // that too, so it's withheld in that case.
  async function handleUndoPantry(item: ShoppingItem) {
    const formattedName = toTitleCase(item.ingredient);
    const productId = addedProductId[formattedName];
    if (!productId) return;

    setPending((prev) => ({ ...prev, [formattedName]: "pantry" }));
    const res = await fetch(`/api/inventory/${productId}`, { method: "DELETE" });
    setPending((prev) => ({ ...prev, [formattedName]: null }));
    if (!res.ok) return;

    setDone((prev) => {
      const next = new Set(prev[formattedName] ?? []);
      next.delete("pantry");
      return { ...prev, [formattedName]: next };
    });
    setAddedProductId((prev) => {
      const next = { ...prev };
      delete next[formattedName];
      return next;
    });
    window.dispatchEvent(new Event("inventory-updated"));
  }

  const allItems = Object.values(missingByCategory).flat();
  const totalItems = allItems.length;

  // In-inventory items: either came from server as inInventory=true OR restocked during current session
  const isItemInPantry = (item: ShoppingItem) =>
    Boolean(item.inInventory || done[item.ingredient]?.has("pantry"));

  // In-catalog items: either matched in DB (inCatalog=true) OR added during current session
  const isItemInProducts = (item: ShoppingItem) =>
    Boolean(item.inCatalog || done[item.ingredient]?.has("products"));

  const stockedItemsCount = allItems.filter(isItemInPantry).length;
  const remainingToBuy = Math.max(0, totalItems - stockedItemsCount);
  const totalOverallNeeded = Math.max(totalItems, 1);
  const overallCoveragePct = Math.min(100, Math.round((stockedItemsCount / totalOverallNeeded) * 100));

  // Rough cost estimate for what's still actually needed - priced items
  // only, so this under-counts rather than guessing at unpriced ones; the
  // "items priced" count next to it makes that partial coverage visible
  // instead of implying the total is exact.
  const itemsStillNeeded = allItems.filter((item) => !isItemInPantry(item));
  const pricedItemsStillNeeded = itemsStillNeeded.filter((item) => item.price != null);
  const tripTotal = pricedItemsStillNeeded.reduce(
    (sum, item) => sum + (item.price ?? 0) * Math.max(item.neededQuantity, 1),
    0,
  );

  const visibleByCategory = hideStocked
    ? Object.fromEntries(
        Object.entries(missingByCategory)
          .map(([category, items]) => [category, items.filter((item) => !isItemInPantry(item))] as const)
          .filter(([, items]) => items.length > 0),
      )
    : missingByCategory;

  const visibleGrouped =
    viewMode === "aisle"
      ? groupByAisle(hideStocked ? allItems.filter((item) => !isItemInPantry(item)) : allItems)
      : visibleByCategory;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header + Week Selector */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">Shopping Trip</h1>
          <p className="mt-1 text-sm text-muted">
            Check off missing groceries as you shop to restock your inventory automatically.
          </p>
        </div>

        {mealPlans.length > 0 && (
          <div className="w-full sm:w-60">
            <label htmlFor="trip-week" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
              Meal Plan Week
            </label>
            <Select
              id="trip-week"
              value={selectedPlanId ?? ""}
              onChange={(e) => setSelectedPlanId(e.target.value)}
            >
              {mealPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  Week of {formatWeek(p.week_start_date)}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {/* Aesthetic Progress Card */}
      {!listLoading && (totalItems > 0 || (shoppingMeta && shoppingMeta.totalRequiredIngredients > 0)) && (
        <div className="mb-8 overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-sm">
          {/* Header row */}
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              </div>
              <div>
                <h2 className="text-sm font-bold text-foreground">Shopping Readiness</h2>
                <p className="text-xs text-muted">Preparedness based on current kitchen inventory</p>
              </div>
            </div>

            <div className="flex items-baseline gap-1.5 self-end sm:self-auto">
              <span className="font-mono text-2xl font-black tracking-tight text-accent">
                {overallCoveragePct}%
              </span>
              <span className="text-xs font-semibold text-muted">stocked</span>
            </div>
          </div>

          {/* Progress track */}
          <div className="h-3 w-full overflow-hidden rounded-full bg-surface-subtle p-0.5">
            <div className="h-full w-full rounded-full overflow-hidden flex bg-transparent">
              <div
                className="h-full bg-accent transition-all duration-500 ease-out"
                style={{ width: `${overallCoveragePct}%` }}
                title={`In inventory: ${stockedItemsCount} of ${totalOverallNeeded}`}
              />
            </div>
          </div>

          {/* Metric cards */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="flex flex-col rounded-2xl border border-border/70 bg-surface-subtle/40 p-3 sm:p-3.5 transition-colors hover:bg-surface-subtle/70">
              <div className="flex items-center gap-1.5 mb-1">
                <span className="h-2 w-2 rounded-full bg-accent" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">In Inventory</span>
              </div>
              <span className="text-lg font-bold text-foreground">{stockedItemsCount}</span>
            </div>

            <div className="flex flex-col rounded-2xl border border-border/70 bg-surface-subtle/40 p-3 sm:p-3.5 transition-colors hover:bg-surface-subtle/70">
              <div className="flex items-center gap-1.5 mb-1">
                <span className="h-2 w-2 rounded-full bg-warning" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Still Needed</span>
              </div>
              <span className="text-lg font-bold text-foreground">{remainingToBuy}</span>
            </div>

            <div className="flex flex-col rounded-2xl border border-border/70 bg-surface-subtle/40 p-3 sm:p-3.5 transition-colors hover:bg-surface-subtle/70">
              <div className="flex items-center gap-1.5 mb-1">
                <span className="h-2 w-2 rounded-full bg-muted/60" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Total Dish Items</span>
              </div>
              <span className="text-lg font-bold text-foreground">{totalOverallNeeded}</span>
            </div>

            <div
              className="flex flex-col rounded-2xl border border-border/70 bg-surface-subtle/40 p-3 sm:p-3.5 transition-colors hover:bg-surface-subtle/70"
              title={`Based on ${pricedItemsStillNeeded.length} of ${itemsStillNeeded.length} still-needed items that have a price on file`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <span className="h-2 w-2 rounded-full bg-accent" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Est. Trip Total</span>
              </div>
              <span className="font-mono text-lg font-bold text-foreground">${tripTotal.toFixed(2)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {listLoading && (
        <div className="relative">
          <div className="pointer-events-none animate-pulse space-y-4 opacity-40 blur-[1px]">
            {[1, 2].map((section) => (
              <div key={section} className="rounded-3xl border border-border bg-card p-6">
                <div className="mb-4 h-5 w-40 rounded-lg bg-surface-subtle" />
                <div className="space-y-3">
                  <div className="h-14 rounded-2xl bg-surface-subtle" />
                  <div className="h-14 rounded-2xl bg-surface-subtle" />
                </div>
              </div>
            ))}
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <LoadingMessages messages={SHOPPING_TRIP_LOADING_MESSAGES} className={OVERLAY_CLASSNAME} />
          </div>
        </div>
      )}

      {/* Missing Items Empty State */}
      {!listLoading && totalItems === 0 && (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border-strong bg-card/50 px-6 py-14 text-center">
          <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-lg font-bold text-foreground">All stocked up!</h2>
          <p className="mt-1.5 max-w-sm text-sm text-muted">
            {mealPlans.length === 0
              ? "Create a weekly meal plan first to calculate your missing groceries."
              : "Every ingredient needed for this week's recipes is already in your kitchen inventory."}
          </p>
          <Link
            href="/meal-plan"
            className="mt-6 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover"
          >
            Go to Meal Plan
          </Link>
        </div>
      )}

      {/* Missing Items Grouped by Dish (or Aisle) */}
      {!listLoading && totalItems > 0 && (
        <div className="space-y-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-full border border-border bg-surface-subtle/70 p-1 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("dish")}
                className={`rounded-full px-3 py-1 font-semibold transition-all ${
                  viewMode === "dish"
                    ? "bg-card text-foreground shadow-xs ring-1 ring-border/60"
                    : "text-muted hover:text-foreground"
                }`}
              >
                By Dish
              </button>
              <button
                type="button"
                onClick={() => setViewMode("aisle")}
                title="Group by store and aisle - better for walking the store"
                className={`rounded-full px-3 py-1 font-semibold transition-all ${
                  viewMode === "aisle"
                    ? "bg-card text-foreground shadow-xs ring-1 ring-border/60"
                    : "text-muted hover:text-foreground"
                }`}
              >
                By Aisle
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-muted">
              <input
                type="checkbox"
                checked={hideStocked}
                onChange={(e) => setHideStocked(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border accent-accent"
              />
              Hide items already in inventory
            </label>
          </div>
          {Object.keys(visibleGrouped).length === 0 && (
            <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted">
              Everything is already in your inventory.
            </div>
          )}
          {Object.entries(visibleGrouped).map(([category, items]) => (
            <section key={category}>
              {/* Category section title banner with distinct aesthetic look */}
              <div className="mb-3.5 flex items-center justify-between rounded-2xl border border-border/80 bg-surface-subtle/60 px-4 py-2.5 backdrop-blur-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-card border border-border text-accent shadow-2xs">
                    {category.toLowerCase().includes("common") ? (
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                      </svg>
                    ) : (
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                      </svg>
                    )}
                  </div>
                  <h2 className="truncate text-xs font-bold uppercase tracking-wider text-foreground">
                    {category}
                  </h2>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {groupRecipeIds[category] && (
                    <Link
                      href={`/recipes?open=${groupRecipeIds[category]}`}
                      className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-semibold text-accent shadow-2xs hover:bg-accent-soft"
                    >
                      See Recipe
                    </Link>
                  )}
                  <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-semibold text-muted shadow-2xs">
                    {items.length} {items.length === 1 ? "item" : "items"}
                  </span>
                </div>
              </div>

              {/* Items Card */}
              <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card shadow-xs">
                {items.map((item) => {
                  const itemPending = pending[item.ingredient];
                  const itemError = errors[item.ingredient];
                  const stocked = isItemInPantry(item);
                  const inCatalog = isItemInProducts(item);

                  return (
                    <li
                      key={`${category}||${item.ingredient}`}
                      className={`p-4 sm:px-5 sm:py-4 transition-all duration-200 ${
                        stocked
                          ? "bg-surface-subtle/40 opacity-60 hover:opacity-80"
                          : "hover:bg-surface-subtle/30"
                      }`}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        {/* Left: Ingredient Name with subtle In Inventory badge */}
                        <div className="flex items-center gap-2.5 min-w-0">
                          <h3
                            className={`text-sm font-semibold tracking-tight transition-colors ${
                              stocked ? "text-muted line-through" : "text-foreground"
                            }`}
                          >
                            {item.ingredient}
                          </h3>
                          {stocked && (
                            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent no-underline">
                              In Inventory
                            </span>
                          )}
                        </div>

                        {/* Center / Right: Store & Aisle & Price Info + Action Buttons */}
                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0">
                          {/* Store Pill, Aisle Badge & Price */}
                          {(item.store || item.aisle || item.price != null) && (
                            <div className="flex items-center gap-1.5 text-xs">
                              {item.store && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle/80 px-2.5 py-0.5 font-medium text-foreground">
                                  <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                                  {item.store}
                                </span>
                              )}
                              {item.aisle && (
                                <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[11px] text-muted">
                                  {item.aisle}
                                </span>
                              )}
                              {item.price != null && (
                                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-mono font-semibold text-accent">
                                  ${item.price.toFixed(2)}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Action Buttons: Explicit naming */}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleAddToProducts(item)}
                              disabled={stocked || inCatalog || (itemPending !== null && itemPending !== undefined)}
                              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                                inCatalog
                                  ? "border border-accent/40 bg-accent-soft text-accent cursor-not-allowed opacity-75"
                                  : stocked
                                    ? "border border-border/60 bg-surface-subtle/50 text-muted cursor-not-allowed opacity-60"
                                    : "border border-border bg-card text-foreground hover:bg-surface-subtle disabled:opacity-50"
                              }`}
                            >
                              {itemPending === "products"
                                ? "Saving…"
                                : inCatalog
                                  ? "✓ In All Products"
                                  : "+ All Products"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddToPantry(item)}
                              disabled={stocked || (itemPending !== null && itemPending !== undefined)}
                              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all shadow-xs ${
                                stocked
                                  ? "bg-accent-soft text-accent ring-1 ring-accent/30 cursor-not-allowed opacity-75"
                                  : "bg-accent text-accent-foreground hover:bg-accent-hover disabled:opacity-50"
                              }`}
                            >
                              {itemPending === "pantry"
                                ? "Adding…"
                                : stocked
                                  ? "✓ In Inventory"
                                  : "+ Inventory"}
                            </button>
                            {addedProductId[item.ingredient] && !item.availableInInventory && (
                              <button
                                type="button"
                                onClick={() => handleUndoPantry(item)}
                                disabled={itemPending !== null && itemPending !== undefined}
                                title="Undo adding this to Inventory"
                                className="text-xs font-medium text-muted underline hover:text-danger disabled:opacity-50"
                              >
                                Undo
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {itemError && (
                        <p className="mt-2 text-xs font-medium text-danger">{itemError}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
    </main>
  );
}

export default function ShoppingTripPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-6xl px-4 py-8 text-sm text-muted sm:px-6">
          Loading shopping trip…
        </main>
      }
    >
      <ShoppingTripContent />
    </Suspense>
  );
}
