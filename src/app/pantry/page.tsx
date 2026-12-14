"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import { toTitleCase } from "@/lib/format/titleCase";
import { planCoversToday } from "@/lib/mealPlans/planCoversToday";
import { CategoryMovePopover } from "@/components/CategoryMovePopover";
import { TrashIcon } from "@/components/TrashIcon";
import { Toast, type ToastMessage } from "@/components/Toast";
import { LoadingMessages, LOADING_MESSAGES_OVERLAY_CLASSNAME as OVERLAY_CLASSNAME } from "@/components/LoadingMessages";

const PANTRY_LOADING_MESSAGES = [
  "Loading your inventory…",
  "Grouping ingredients by category…",
];

const UNCATEGORIZED = "Uncategorized";

// Kitchen order for the categories the app knows about. The canonical names
// sit next to the short names the data actually uses ("Dairy", "Spices",
// "Oils"...), so both kinds sort into the same slot. Anything not listed - a
// custom category - sorts alphabetically after these, Uncategorized last.
const CATEGORY_ORDER = [
  "Spices & Masalas",
  "Spices",
  "Dairy & Paneer",
  "Dairy",
  "Vegetables & Herbs",
  "Fruits & Vegetables",
  "Herbs",
  "Lentils & Legumes",
  "Pulses & Noodles",
  "Sauces, Pastes & Condiments",
  "Oils & Vinegars",
  "Oils",
  "Breads, Dough & Tortillas",
  "Breads",
  "Baking & Pantry Staples",
  "Frozen",
];

function categoryRank(category: string): number {
  const index = CATEGORY_ORDER.indexOf(category);
  return index === -1 ? CATEGORY_ORDER.length : index;
}

function compareCategories(a: string, b: string): number {
  if (a === b) return 0;
  if (a === UNCATEGORIZED) return 1;
  if (b === UNCATEGORIZED) return -1;
  return categoryRank(a) - categoryRank(b) || a.localeCompare(b);
}

// Only what this page renders: names, the owning stores and the category.
// Quantity lives in the database but is deliberately not part of the
// inventory view.
type Batch = {
  batch_id: string;
  product_id: string;
  products: {
    name: string;
    store: "Walmart" | "HEB" | "Costco" | "Trader Joe's";
    category: string | null;
  } | null;
};

type AggregatedItem = {
  // Every product row that shares this display name - a plain product
  // name like "Milk" can legitimately exist as two separate `products`
  // rows (one per store, since the DB's uniqueness is on (name, store)),
  // but the pantry displays one combined row for it. Category/delete
  // actions have to apply to every id here, not just the first one seen,
  // or whichever store wasn't acted on silently keeps its old state.
  productIds: string[];
  name: string;
  category: string | null;
  stores: string[];
};

function rowKeyFor(item: AggregatedItem): string {
  return item.productIds.join(",");
}

function aggregateByProduct(batches: Batch[]): AggregatedItem[] {
  const map = new Map<string, AggregatedItem>();
  for (const b of batches) {
    const rawName = b.products?.name ?? "Unknown product";
    const formattedName = toTitleCase(rawName);
    const key = formattedName.toLowerCase();
    const store = b.products?.store;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        productIds: [b.product_id],
        name: formattedName,
        category: b.products?.category ?? null,
        stores: store ? [store] : [],
      });
    } else {
      if (!existing.productIds.includes(b.product_id)) {
        existing.productIds.push(b.product_id);
      }
      if (!existing.category && b.products?.category) {
        existing.category = b.products.category;
      }
      if (store && !existing.stores.includes(store)) {
        existing.stores.push(store);
      }
    }
  }
  return [...map.values()];
}

function groupByCategory(items: AggregatedItem[]): [string, AggregatedItem[]][] {
  const groups = new Map<string, AggregatedItem[]>();
  for (const item of items) {
    const key = item.category ?? UNCATEGORIZED;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  const ordered = [...groups.entries()].sort(([a], [b]) => compareCategories(a, b));
  for (const [, group] of ordered) {
    group.sort((a, b) => a.name.localeCompare(b.name));
  }
  return ordered;
}

// One headline number in the page header, matching the Home page's stat
// cards: uppercase micro-label, serif numeral, muted caption. With an href
// the whole card is a link to where that number comes from.
function StatCard({
  label,
  value,
  caption,
  tone = "default",
  href,
}: {
  label: React.ReactNode;
  value: string | number;
  caption: React.ReactNode;
  tone?: "default" | "warning" | "accent";
  href?: string;
}) {
  const toneBox = {
    default: "border-border bg-card",
    warning: "border-warning/25 bg-warning-soft/30",
    accent: "border-accent/25 bg-accent-soft/30",
  }[tone];
  const toneValue = {
    default: "text-foreground",
    warning: "text-warning",
    accent: "text-accent",
  }[tone];
  const className = `flex flex-col justify-between gap-1 rounded-2xl border px-3 py-3 shadow-xs sm:px-4 sm:py-3.5 ${toneBox} ${
    href ? "transition-colors hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" : ""
  }`;
  const body = (
    <>
      <span className="text-[10px] font-semibold uppercase leading-tight tracking-wider text-muted sm:text-[11px]">
        {label}
      </span>
      <span className={`font-serif text-[26px] font-semibold leading-none sm:text-3xl ${toneValue}`}>
        {value}
      </span>
      <span className="text-[11px] leading-tight text-muted sm:text-xs">{caption}</span>
    </>
  );
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

type MealPlanSummary = { id: string; week_start_date: string };

// "Missing this week" card: loading, no plan covers today, or the count of
// ingredients this week's plan still needs (the Shopping Trip list's own
// neededToBuy, so the two always agree).
type WeekPlanStat =
  | { status: "loading" }
  | { status: "none" }
  | { status: "error" }
  | { status: "ok"; planId: string; missing: number };

// ─── Grip/drag handle icon ───────────────────────────────────────────────────
function GripIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

export default function PantryPage() {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Custom categories state
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);
  const [confirmDeleteCategory, setConfirmDeleteCategory] = useState<string | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<string | null>(null);

  // The categories products are actually filed under: the catalog's own
  // (the names All Products shows) plus any custom category, empty or not.
  // Loaded once on mount; if either request fails only its half is missing.
  const [catalogCategories, setCatalogCategories] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/api/products")
      .then((res) => res.json())
      .then((data: { products?: { category: string | null }[] }) => {
        if (!active) return;
        const used = (data.products ?? [])
          .map((product) => product.category)
          .filter((category): category is string => Boolean(category));
        setCatalogCategories([...new Set(used)]);
      })
      .catch(() => {});
    fetch("/api/categories")
      .then((res) => res.json())
      .then((data: { categories?: string[] }) => {
        if (active) setCustomCategories(data.categories ?? []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Drag-and-drop state
  const [draggedItem, setDraggedItem] = useState<AggregatedItem | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);
  const dragCounter = useRef<Map<string, number>>(new Map());
  // Delete state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Initial load: state already starts as "loading" (batches null, no
  // error), so only the async result is written here.
  const fetchPantry = useCallback(() => {
    fetch("/api/pantry")
      .then((res) => {
        if (!res.ok) throw new Error(`The inventory could not be loaded (${res.status}).`);
        return res.json();
      })
      .then((data) => setBatches(data.batches ?? []))
      .catch((err: unknown) => {
        setLoadError(
          err instanceof Error ? err.message : "The inventory could not be loaded.",
        );
      });
  }, []);

  // Header cards that depend on recipes and the meal plan, not just the
  // batch list: how many saved recipes can be cooked from stock now, and
  // what this week's plan is still missing. Both change whenever stock does.
  const [readyCount, setReadyCount] = useState<number | null>(null);
  const [weekPlan, setWeekPlan] = useState<WeekPlanStat>({ status: "loading" });

  const fetchStats = useCallback(() => {
    fetch("/api/recipes/ready-to-cook")
      .then((res) => res.json())
      .then((data: { ready?: unknown[]; error?: string }) => {
        if (!data.error) setReadyCount((data.ready ?? []).length);
      })
      .catch(() => {});

    fetch("/api/meal-plans")
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then(async (data: { mealPlans?: MealPlanSummary[] }) => {
        const thisWeek = (data.mealPlans ?? []).find((p) => planCoversToday(p.week_start_date));
        if (!thisWeek) {
          setWeekPlan({ status: "none" });
          return;
        }
        const res = await fetch(`/api/meal-plans/${thisWeek.id}/shopping-list`);
        if (!res.ok) throw new Error();
        const list: { meta?: { neededToBuy?: number } } = await res.json();
        setWeekPlan({ status: "ok", planId: thisWeek.id, missing: list.meta?.neededToBuy ?? 0 });
      })
      .catch(() => setWeekPlan({ status: "error" }));
  }, []);

  useEffect(() => {
    fetchPantry();
    fetchStats();
    // Stock added or removed in another tab (Scan, Shopping Trip, Home's
    // "+ ingredient") bumps this key; refetch so this tab isn't stale.
    const onStorage = (e: StorageEvent) => {
      if (e.key === "inventory-updated") {
        fetchPantry();
        fetchStats();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [fetchPantry, fetchStats]);

  // Retry button: reset to the loading state, then fetch again.
  const loadPantry = useCallback(() => {
    setLoadError(null);
    setBatches(null);
    fetchPantry();
  }, [fetchPantry]);

  // ─── Add new custom category (persisted server-side via /api/categories) ──
  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCategory) return;
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;

    const formatted = toTitleCase(trimmed);
    if (moveTargets.some((c) => c.toLowerCase() === formatted.toLowerCase())) {
      setToast({ type: "error", text: `Category "${formatted}" already exists.` });
      return;
    }

    setSavingCategory(true);
    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: formatted }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setToast({ type: "error", text: data?.error ?? "Failed to create category." });
        return;
      }

      setCustomCategories((prev) => [...prev, formatted]);
      setNewCategoryName("");
      setIsCreatingCategory(false);
    } finally {
      setSavingCategory(false);
    }
  };

  // ─── Delete an empty custom category - requires an explicit confirm step,
  // same as item removal, since it's a destructive action with no undo ────
  const handleDeleteCustomCategory = async (catToDelete: string) => {
    if (deletingCategory) return;
    setDeletingCategory(catToDelete);
    try {
      const res = await fetch(`/api/categories/${encodeURIComponent(catToDelete)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setToast({ type: "error", text: data?.error ?? "Failed to delete category." });
        return;
      }
      setCustomCategories((prev) => prev.filter((c) => c !== catToDelete));
    } finally {
      setDeletingCategory(null);
      setConfirmDeleteCategory(null);
    }
  };

  // ─── Category change via PATCH /api/products/[id] ─────────────────────────
  // Applied to every product id sharing this pantry row's display name
  // (see the AggregatedItem comment) - a row can represent the same
  // ingredient at two different stores, and both need to move together or
  // the one left behind silently keeps its old category.
  const handleCategoryChange = useCallback(
    async (productIds: string[], newCategory: string): Promise<boolean> => {
      const categoryValue = newCategory === UNCATEGORIZED ? null : newCategory;

      // Optimistic update on batches
      setBatches((prev) =>
        prev
          ? prev.map((b) =>
              productIds.includes(b.product_id)
                ? {
                    ...b,
                    products: b.products
                      ? { ...b.products, category: categoryValue }
                      : null,
                  }
                : b,
            )
          : prev,
      );

      const refresh = async () => {
        const refreshRes = await fetch("/api/pantry");
        if (!refreshRes.ok) return;
        const data = await refreshRes.json();
        setBatches(data.batches ?? []);
      };

      try {
        const results = await Promise.all(
          productIds.map((productId) =>
            fetch(`/api/products/${productId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ category: categoryValue }),
            }),
          ),
        );
        if (results.some((res) => !res.ok)) {
          const failed = results.find((res) => !res.ok);
          const errData = await failed?.json().catch(() => null);
          setToast({
            type: "error",
            text: errData?.error || "Failed to update category. Check database constraints.",
          });
          // Revert on failure
          await refresh();
          return false;
        }
        return true;
      } catch {
        // Revert on network error
        await refresh();
        setToast({ type: "error", text: "Failed to update category. Check your connection." });
        return false;
      }
    },
    [],
  );

  // ─── Remove from inventory only via DELETE /api/inventory/[productId] ─────
  // Clears the batches but keeps the product in the catalog (price/aisle
  // history intact) so it can be re-stocked later. Runs across every product
  // id sharing this row (see AggregatedItem comment) so removing a cross-store
  // duplicate actually clears both, not just whichever store was aggregated
  // first.
  const handleRemoveFromInventory = useCallback(
    async (item: AggregatedItem): Promise<boolean> => {
      const rowKey = rowKeyFor(item);
      setDeletingId(rowKey);
      try {
        const results = await Promise.all(
          item.productIds.map((productId) =>
            fetch(`/api/inventory/${productId}`, { method: "DELETE" }),
          ),
        );
        // Drop whatever was actually cleared, even on a partial failure, so
        // the list matches the database and a retry only covers the rest.
        const removedIds = item.productIds.filter((_, i) => results[i].ok);
        setBatches((prev) =>
          prev ? prev.filter((b) => !removedIds.includes(b.product_id)) : prev,
        );
        if (removedIds.length < item.productIds.length) {
          setToast({ type: "error", text: "Some items could not be removed. Please retry." });
          if (removedIds.length === 0) return false;
        }
        try {
          window.dispatchEvent(
            new CustomEvent("inventory-updated", { detail: { productIds: removedIds } }),
          );
          localStorage.setItem("inventory-updated", String(Date.now()));
        } catch {
          // ignore
        }
        // Removing stock can change what's cookable and what the plan needs.
        fetchStats();
        // Only a full removal reports success (the caller's success toast
        // would otherwise replace the partial-failure one above).
        return removedIds.length === item.productIds.length;
      } finally {
        setDeletingId(null);
        setConfirmDeleteId(null);
      }
    },
    [fetchStats],
  );

  // ─── Drag event handlers ──────────────────────────────────────────────────
  const handleDragStart = useCallback(
    (e: React.DragEvent, item: AggregatedItem) => {
      setDraggedItem(item);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", item.productIds.join(","));
      if (e.currentTarget instanceof HTMLElement) {
        e.currentTarget.style.opacity = "0.4";
      }
    },
    [],
  );

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = "1";
    }
    setDraggedItem(null);
    setDragOverCategory(null);
    dragCounter.current.clear();
  }, []);

  const handleDragEnter = useCallback(
    (e: React.DragEvent, category: string) => {
      e.preventDefault();
      const count = (dragCounter.current.get(category) ?? 0) + 1;
      dragCounter.current.set(category, count);
      if (count === 1) {
        setDragOverCategory(category);
      }
    },
    [],
  );

  const handleDragLeave = useCallback(
    (e: React.DragEvent, category: string) => {
      e.preventDefault();
      const count = (dragCounter.current.get(category) ?? 1) - 1;
      dragCounter.current.set(category, count);
      if (count <= 0) {
        dragCounter.current.delete(category);
        setDragOverCategory((prev) => (prev === category ? null : prev));
      }
    },
    [],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent, targetCategory: string) => {
      e.preventDefault();
      setDragOverCategory(null);
      dragCounter.current.clear();

      if (!draggedItem) return;

      const sourceCategory = draggedItem.category ?? UNCATEGORIZED;
      if (sourceCategory === targetCategory) {
        setDraggedItem(null);
        return;
      }

      void handleCategoryChange(draggedItem.productIds, targetCategory);
      setDraggedItem(null);
    },
    [draggedItem, handleCategoryChange],
  );

  const allItems = batches ? aggregateByProduct(batches) : null;
  const query = search.trim().toLowerCase();

  // Search covers the ingredient name, its category and the stores that stock
  // it, so "dairy" or "walmart" both narrow the list.
  const filteredItems = allItems
    ? allItems.filter((item) => {
        if (!query) return true;
        const haystack = [
          item.name,
          item.category ?? UNCATEGORIZED,
          ...item.stores,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      })
    : null;

  const grouped = filteredItems ? groupByCategory(filteredItems) : [];

  // Every category a row can be moved to: the ones in use (from the catalog,
  // and from items on hand in case that request failed), any custom category,
  // and Uncategorized. Categories nothing is filed under are not offered.
  const moveTargets = [
    ...new Set([
      ...catalogCategories,
      ...(allItems ?? []).map((item) => item.category ?? UNCATEGORIZED),
      ...customCategories,
      UNCATEGORIZED,
    ]),
  ].sort(compareCategories);

  // Sections to render: categories with items, plus empty custom categories so
  // they stay visible and droppable. A search hides the empty ones.
  const displayCategories: [string, AggregatedItem[]][] = [
    ...grouped,
    ...(query
      ? []
      : customCategories
          .filter((category) => !grouped.some(([name]) => name === category))
          .map((category): [string, AggregatedItem[]] => [category, []])),
  ].sort(([a], [b]) => compareCategories(a, b));

  // Header numbers, always computed from the whole inventory rather than the
  // filtered list.
  const itemCount = allItems?.length ?? 0;

  // "Missing this week" card. Opens that week's Shopping Trip list; with no
  // plan for this week it points to Meal Plan instead.
  const missingCard =
    weekPlan.status === "ok"
      ? {
          value: weekPlan.missing,
          caption:
            weekPlan.missing > 0 ? (
              <>
                to buy<span className="hidden sm:inline"> for the plan</span>
              </>
            ) : (
              "all in stock"
            ),
          tone: weekPlan.missing > 0 ? ("warning" as const) : ("accent" as const),
          href: `/shopping-trip?planId=${weekPlan.planId}`,
        }
      : weekPlan.status === "none"
        ? { value: "—", caption: "no plan this week", tone: "default" as const, href: "/meal-plan" }
        : weekPlan.status === "error"
          ? { value: "—", caption: "couldn't load", tone: "default" as const, href: undefined }
          : { value: "…", caption: "checking plan", tone: "default" as const, href: undefined };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      <Toast message={toast} onDismiss={() => setToast(null)} />

      {/* Page header - title alongside the three headline numbers, matching
          the Home page's stat cards */}
      <section className="mb-6 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">
            Inventory
          </h1>
          <p className="text-sm text-muted">
            Ingredients currently on hand, organized by category.
          </p>
        </div>

        <div className="grid shrink-0 grid-cols-3 gap-2 sm:gap-3">
          <StatCard
            label="Items"
            value={allItems ? itemCount : "…"}
            caption="in stock"
          />
          <StatCard
            label={
              <>
                Missing<span className="hidden sm:inline"> this week</span>
              </>
            }
            value={missingCard.value}
            caption={missingCard.caption}
            tone={missingCard.tone}
            href={missingCard.href}
          />
          <StatCard
            // Under 380px "Ready to cook" wraps to two lines and knocks the
            // number out of line with the other cards, so "to cook" moves
            // into the caption there.
            label={
              <>
                Ready<span className="hidden min-[380px]:inline"> to cook</span>
              </>
            }
            value={readyCount ?? "…"}
            caption={
              readyCount === null ? (
                "checking recipes"
              ) : (
                <>
                  <span className="min-[380px]:hidden">to cook now</span>
                  <span className="hidden min-[380px]:inline">
                    {readyCount === 1 ? "recipe now" : "recipes now"}
                  </span>
                </>
              )
            }
            tone={readyCount ? "accent" : "default"}
            href="/home#what-to-cook"
          />
        </div>
      </section>

      {/* Toolbar: search, then the actions. Adding stock is the primary action;
          creating a category is occasional, so it stays secondary. */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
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
            placeholder="Search by ingredient, category or store…"
            className="w-full rounded-2xl border border-border bg-card py-2.5 pl-10 pr-10 text-sm text-foreground shadow-xs placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              title="Clear search"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-xs text-muted hover:bg-surface-subtle hover:text-foreground"
            >
              ✕
            </button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href="/scan"
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-3.5 py-2.5 text-sm font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover"
          >
            <span className="text-sm leading-none">+</span>
            <span>Add / Scan Product</span>
          </Link>

          <button
            type="button"
            onClick={() => setIsCreatingCategory((v) => !v)}
            className="inline-flex items-center justify-center rounded-full border border-border bg-card px-3.5 py-2.5 text-sm font-semibold text-foreground shadow-xs transition-all hover:bg-surface-subtle"
          >
            New Category
          </button>
        </div>
      </div>

      {query && filteredItems && (
        <p className="-mt-3 mb-5 text-xs text-muted">
          {filteredItems.length} matching item{filteredItems.length === 1 ? "" : "s"}
        </p>
      )}

      {/* Inline Create Category Form Modal/Banner */}
      {isCreatingCategory && (
        <form
          onSubmit={handleAddCategory}
          className="mb-6 rounded-2xl border border-accent/30 bg-accent-soft/20 p-4 shadow-xs"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <label
                htmlFor="new-category-input"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted"
              >
                Category Name
              </label>
              <input
                id="new-category-input"
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="e.g. Snacks & Sweets, Beverages, Frozen..."
                autoFocus
                disabled={savingCategory}
                className="w-full rounded-xl border border-border bg-card px-3.5 py-2 text-sm text-foreground shadow-xs placeholder:text-muted/60 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-60"
              />
            </div>
            <div className="flex items-center gap-2 pt-2 sm:pt-4">
              <button
                type="submit"
                disabled={!newCategoryName.trim() || savingCategory}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover disabled:opacity-50"
              >
                {savingCategory ? "Creating…" : "Create"}
              </button>
              <button
                type="button"
                disabled={savingCategory}
                onClick={() => {
                  setIsCreatingCategory(false);
                  setNewCategoryName("");
                }}
                className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-muted hover:bg-surface-subtle disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Loading Skeleton */}
      {batches === null && !loadError && (
        <div className="relative">
          <div className="pointer-events-none flex flex-col gap-6 opacity-40 blur-[1px]">
            {[1, 2].map((section) => (
              <div key={section} className="animate-pulse">
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="h-5 w-40 rounded-lg bg-surface-subtle" />
                  <div className="h-5 w-14 rounded-full bg-surface-subtle" />
                </div>
                <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="px-4 py-3.5">
                      <div className="h-4 w-48 rounded bg-surface-subtle" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <LoadingMessages messages={PANTRY_LOADING_MESSAGES} className={OVERLAY_CLASSNAME} />
          </div>
        </div>
      )}

      {/* Load failure with a retry - without an error path the skeleton
          would spin forever. */}
      {loadError && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-danger/40 bg-danger-soft/40 px-6 py-12 text-center">
          <h2 className="text-base font-semibold text-foreground">Couldn&apos;t load your inventory</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">{loadError}</p>
          <button
            type="button"
            onClick={loadPantry}
            className="mt-5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover"
          >
            Try again
          </button>
        </div>
      )}

      {/* Drag rail - every category is a drop target in one compact strip, so
          the list below keeps its shape while dragging */}
      {draggedItem && (
        <div className="sticky top-(--app-header-h) z-20 mb-4 flex flex-wrap items-center gap-1.5 rounded-2xl border border-accent/40 bg-accent-soft/40 p-2 shadow-sm backdrop-blur-md">
          <span className="px-1 text-xs font-semibold text-accent">Move to:</span>
          {moveTargets.map((cat) => (
            <button
              key={cat}
              type="button"
              onDragEnter={(e) => handleDragEnter(e, cat)}
              onDragLeave={(e) => handleDragLeave(e, cat)}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, cat)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                dragOverCategory === cat
                  ? "border-accent bg-accent text-accent-foreground"
                  : "border-border bg-card text-foreground"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Categorized List Sections */}
      {batches !== null && displayCategories.length > 0 && (
        <div className="flex flex-col gap-6">
          {displayCategories.map(([category, items]) => {
            const isDragTarget =
              dragOverCategory === category &&
              (draggedItem?.category ?? UNCATEGORIZED) !== category;

            const isCustom = customCategories.includes(category);

            return (
              <section
                key={category}
                onDragEnter={(e) => handleDragEnter(e, category)}
                onDragLeave={(e) => handleDragLeave(e, category)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, category)}
              >
                <div className="sticky top-(--app-header-h) z-10 -mx-1 mb-2 flex items-center justify-between gap-2 border-b border-border/60 bg-background/95 px-1 py-2 backdrop-blur-md">
                  <h2 className="truncate text-sm font-semibold uppercase tracking-wider text-muted">
                    {category}
                  </h2>
                  <div className="flex shrink-0 items-center gap-2">
                    {/* Empty custom categories can be removed - explicit confirm,
                        same as item removal, since there is no undo */}
                    {isCustom && items.length === 0 && (
                      confirmDeleteCategory === category ? (
                        <span className="flex items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomCategory(category)}
                            disabled={deletingCategory === category}
                            className="font-semibold text-danger hover:underline disabled:opacity-50"
                          >
                            {deletingCategory === category ? "Removing…" : "Confirm remove"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCategory(null)}
                            className="text-muted hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCategory(category)}
                          title="Delete empty category"
                          className="rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold text-muted transition-colors hover:border-danger/40 hover:text-danger"
                        >
                          Remove category
                        </button>
                      )
                    )}
                    <span className="rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold text-muted">
                      {items.length} {items.length === 1 ? "item" : "items"}
                    </span>
                  </div>
                </div>

                <ul
                  className={`divide-y divide-border overflow-hidden rounded-2xl border-2 bg-card shadow-xs transition-all duration-200 ${
                    isDragTarget
                      ? "border-accent bg-accent-soft/30 ring-2 ring-accent/20"
                      : "border-border"
                  } ${items.length === 0 ? "min-h-[56px]" : ""}`}
                >
                  {items.length === 0 && (
                    <li className="flex items-center justify-center px-4 py-4 text-sm italic text-muted">
                      {draggedItem
                        ? `Drop here to move to ${category}`
                        : "No ingredients in this category yet."}
                    </li>
                  )}
                  {items.map((item) => {
                    const rowKey = rowKeyFor(item);
                    return (
                      <li
                        key={rowKey}
                        draggable
                        onDragStart={(e) => handleDragStart(e, item)}
                        onDragEnd={handleDragEnd}
                        className={`group flex items-center gap-2.5 px-3 py-2.5 text-sm transition-colors hover:bg-surface-subtle/50 sm:gap-3 sm:px-4 sm:py-3 ${
                          draggedItem && rowKeyFor(draggedItem) === rowKey ? "opacity-40" : ""
                        }`}
                      >
                        {/* Drag handle */}
                        <span className="shrink-0 cursor-grab text-muted/40 transition-colors group-hover:text-muted active:cursor-grabbing">
                          <GripIcon className="h-4 w-4" />
                        </span>

                        {/* Name + stores */}
                        <div className="min-w-0 flex-1">
                          <span
                            className="line-clamp-2 break-words font-medium text-foreground"
                            title={item.name}
                          >
                            {item.name}
                          </span>
                          {item.stores.length > 0 && (
                            <span className="block truncate text-[11px] text-muted">
                              {item.stores.join(" · ")}
                            </span>
                          )}
                        </div>

                        {confirmDeleteId === rowKey ? (
                          <span className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await handleRemoveFromInventory(item);
                                if (ok) {
                                  setToast({
                                    type: "success",
                                    text: `${item.name} removed from inventory.`,
                                  });
                                }
                              }}
                              disabled={deletingId === rowKey}
                              title="Clears it from your inventory but keeps it in your All Products catalog"
                              className="rounded-lg bg-danger px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-danger/80 disabled:opacity-50"
                            >
                              {deletingId === rowKey ? "…" : "Remove"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:bg-surface-subtle"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <span className="flex shrink-0 items-center gap-1">
                            <CategoryMovePopover
                              categories={moveTargets}
                              current={item.category ?? UNCATEGORIZED}
                              onSelect={(cat) => handleCategoryChange(item.productIds, cat)}
                              label={`Move ${item.name} to a different category`}
                            />
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(rowKey)}
                              aria-label={`Delete ${item.name}`}
                              title="Remove from pantry"
                              className="flex h-10 w-10 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger sm:h-9 sm:w-9"
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {allItems && allItems.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-card/50 px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
              <rect x="4" y="3" width="16" height="18" rx="2" />
              <path d="M4 10h16M9 3v7M9 21v-7" />
            </svg>
          </div>
          <h2 className="text-base font-semibold text-foreground">Your inventory is empty</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">
            Log groceries from your All Products catalog or scan a barcode to start tracking what&apos;s in your kitchen.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link
              href="/scan"
              className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover"
            >
              Scan a Product
            </Link>
            <Link
              href="/catalog"
              className="rounded-full border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-surface-subtle"
            >
              Browse Catalog
            </Link>
          </div>
        </div>
      )}

      {/* No Search Matches */}
      {allItems && allItems.length > 0 && grouped.length === 0 && (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted">
            No ingredients match{query ? ` "${search}"` : ""}.
          </p>
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="mt-3 text-xs font-semibold text-accent hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>
      )}
    </main>
  );
}
