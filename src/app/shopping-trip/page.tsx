"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toTitleCase } from "@/lib/format/titleCase";

type MealPlan = { id: string; week_start_date: string };

type ShoppingItem = {
  ingredient: string;
  neededQuantity: number;
  unit: string | null;
  store: "Walmart" | "HEB" | null;
  aisle: string | null;
  price: number | null;
  category: string;
};

type ItemAction = "pantry" | "products";

function formatWeek(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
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
      }
    }
    if (map.size > 0) {
      result[category] = [...map.values()];
    }
  }

  return result;
}

export default function ShoppingTripPage() {
  const [mealPlans, setMealPlans] = useState<MealPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [missingByCategory, setMissingByCategory] = useState<Record<string, ShoppingItem[]>>({});
  const [loadedPlanId, setLoadedPlanId] = useState<string | null>(null);
  const listLoading = Boolean(selectedPlanId) && loadedPlanId !== selectedPlanId;

  const [pending, setPending] = useState<Record<string, ItemAction | null>>({});
  const [done, setDone] = useState<Record<string, Set<ItemAction>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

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

  useEffect(() => {
    if (!selectedPlanId) return;
    let active = true;
    fetch(`/api/meal-plans/${selectedPlanId}/shopping-list`)
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        setLoadedPlanId(selectedPlanId);
        if (!ok) return;
        setMissingByCategory(normalizeAndDedupeShoppingList(data.groupedByDish ?? {}));
        setDone({});
        setErrors({});
      });
    return () => {
      active = false;
    };
  }, [selectedPlanId]);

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
        quantity: item.neededQuantity,
        unit: item.unit ?? "ea",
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
      next.add("pantry");
      return { ...prev, [formattedName]: next };
    });
  }

  const allItems = Object.values(missingByCategory).flat();
  const totalItems = allItems.length;
  const completedItems = allItems.filter((item) => done[item.ingredient]?.has("pantry")).length;
  const progressPct = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header + Week Selector */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Shopping Trip</h1>
          <p className="mt-1 text-sm text-muted">
            Check off missing groceries as you shop to restock your inventory automatically.
          </p>
        </div>

        {mealPlans.length > 0 && (
          <div className="w-full sm:w-56">
            <label htmlFor="trip-week" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
              Meal Plan Week
            </label>
            <select
              id="trip-week"
              value={selectedPlanId ?? ""}
              onChange={(e) => setSelectedPlanId(e.target.value)}
              className="w-full rounded-xl border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground shadow-xs focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              {mealPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  Week of {formatWeek(p.week_start_date)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Trip Progress Card */}
      {!listLoading && totalItems > 0 && (
        <div className="mb-6 rounded-2xl border border-border bg-card p-4 shadow-xs">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold">
            <span className="text-foreground">Shopping Progress</span>
            <span className="font-mono text-accent">
              {completedItems} / {totalItems} stocked ({progressPct}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {listLoading && (
        <div className="animate-pulse space-y-4">
          {[1, 2].map((section) => (
            <div key={section} className="rounded-2xl border border-border bg-card p-5">
              <div className="mb-3 h-4 w-36 rounded bg-surface-subtle" />
              <div className="space-y-3">
                <div className="h-12 rounded-xl bg-surface-subtle" />
                <div className="h-12 rounded-xl bg-surface-subtle" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Missing Items Empty State */}
      {!listLoading && totalItems === 0 && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-card/50 px-6 py-12 text-center">
          <h2 className="text-base font-semibold text-foreground">All stocked up!</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">
            {mealPlans.length === 0
              ? "Create a weekly meal plan first to calculate your missing groceries."
              : "Every ingredient needed for this week's recipes is already in your inventory."}
          </p>
          <Link
            href="/meal-plan"
            className="mt-5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover"
          >
            Go to Meal Plan
          </Link>
        </div>
      )}

      {/* Missing Items Grouped by Dish */}
      {!listLoading && totalItems > 0 && (
        <div className="space-y-6">
          {Object.entries(missingByCategory).map(([category, items]) => (
            <section key={category}>
              <div className="mb-2.5 flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-accent">
                  {category}
                </h2>
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                  {items.length}
                </span>
              </div>

              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
                {items.map((item) => {
                  const itemPending = pending[item.ingredient];
                  const itemDone = done[item.ingredient] ?? new Set<ItemAction>();
                  const itemError = errors[item.ingredient];
                  const stocked = itemDone.has("pantry");
                  const inCatalog = itemDone.has("products");

                  return (
                    <li
                      key={`${category}||${item.ingredient}`}
                      className={`px-4 py-3.5 transition-colors ${
                        stocked ? "bg-accent-soft/25" : "hover:bg-surface-subtle/40"
                      }`}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-sm font-semibold ${
                                stocked ? "text-muted line-through" : "text-foreground"
                              }`}
                            >
                              {item.ingredient}
                            </span>
                            {item.neededQuantity > 0 && (
                              <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-medium text-muted">
                                {Number(item.neededQuantity.toFixed(2))} {item.unit ?? ""}
                              </span>
                            )}
                          </div>
                          {(item.store || item.aisle || item.price != null) && (
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                              {item.store && <span>{item.store}</span>}
                              {item.aisle && <span>· {item.aisle}</span>}
                              {item.price != null && (
                                <span className="font-mono font-medium text-foreground">
                                  · ${item.price.toFixed(2)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            onClick={() => handleAddToProducts(item)}
                            disabled={itemPending !== null && itemPending !== undefined}
                            className={`flex-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all disabled:opacity-50 sm:flex-initial ${
                              inCatalog
                                ? "border border-accent/40 bg-accent-soft text-accent"
                                : "border border-border bg-surface-subtle text-foreground hover:border-border-strong"
                            }`}
                          >
                            {itemPending === "products"
                              ? "Saving…"
                              : inCatalog
                                ? "✓ Products"
                                : "+ Products"}
                          </button>
                          <button
                            onClick={() => handleAddToPantry(item)}
                            disabled={itemPending !== null && itemPending !== undefined}
                            className={`flex-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all disabled:opacity-50 sm:flex-initial ${
                              stocked
                                ? "bg-accent-soft text-accent ring-1 ring-accent/40"
                                : "bg-accent text-accent-foreground shadow-xs hover:bg-accent-hover"
                            }`}
                          >
                            {itemPending === "pantry"
                              ? "Stocking…"
                              : stocked
                                ? "✓ In Inventory"
                                : "+ Inventory"}
                          </button>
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
    </main>
  );
}
