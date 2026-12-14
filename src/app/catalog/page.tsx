"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PRODUCT_CATEGORIES } from "@/lib/inventory/productCategories";
import { toTitleCase } from "@/lib/format/titleCase";
import { CategoryMovePopover } from "@/components/CategoryMovePopover";
import { QuickEditPopover } from "@/components/QuickEditPopover";
import { TrashIcon } from "@/components/TrashIcon";
import { Select } from "@/components/Select";
import { LoadingMessages, LOADING_MESSAGES_OVERLAY_CLASSNAME as OVERLAY_CLASSNAME } from "@/components/LoadingMessages";

type SortMode = "category" | "name" | "price" | "aisle";

const CATALOG_LOADING_MESSAGES = [
  "Loading your product catalog…",
  "Sorting categories alphabetically…",
  "Checking inventory status for each product…",
];

const UNCATEGORIZED = "Uncategorized";

// ─── Grip/drag handle icon (matches Inventory) ──────────────────────────────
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

type BudgetSummary = {
  last7Days: { total: number; count: number };
  last30Days: { total: number; count: number };
  recent: { productName: string; store: "Walmart" | "HEB" | "Costco" | "Trader Joe's" | null; total: number | null; purchasedAt: string }[];
};

type Product = {
  id: string;
  name: string;
  store: "Walmart" | "HEB" | "Costco" | "Trader Joe's";
  aisle: string | null;
  price: number | null;
  category: string | null;
  last_updated: string;
  inInventory: boolean;
};

// Products arriving here are already deduped server-side on every GET
// (mergeDuplicateProducts groups by store + canonical_ingredient, which
// for a plain name with no alias match is just its lowercased form - a
// superset of "same name, same store"). An earlier version of this
// function re-deduped client-side by exact name+store, which was purely
// cosmetic: it could hide a real duplicate row behind the one it chose to
// display, so deleting the visible card left the hidden duplicate (and
// its own inventory_batches/price_history) orphaned in the DB. Grouping
// by category here is just a display concern, not a data-integrity one.
function groupByCategory(products: Product[]): [string, Product[]][] {
  const groups = new Map<string, Product[]>();
  for (const p of products) {
    const formatted = { ...p, name: toTitleCase(p.name) };
    const key = formatted.category ?? UNCATEGORIZED;
    const group = groups.get(key);
    if (group) group.push(formatted);
    else groups.set(key, [formatted]);
  }

  const ordered = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [, group] of ordered) {
    group.sort((a, b) => a.name.localeCompare(b.name));
  }
  return ordered;
}

export default function CatalogPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [search, setSearch] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteWarning, setDeleteWarning] = useState<{ id: string; message: string } | null>(null);

  const [savingId, setSavingId] = useState<string | null>(null);
  const [removingStockId, setRemovingStockId] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [budget, setBudget] = useState<BudgetSummary | null>(null);

  const [sortMode, setSortMode] = useState<SortMode>("category");
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());

  // Custom categories state (shared server-side list with Inventory)
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");

  // Drag-and-drop state
  const [draggedItem, setDraggedItem] = useState<Product | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);
  const dragCounter = useRef<Map<string, number>>(new Map());

  const loadProducts = useCallback(async () => {
    const res = await fetch("/api/products");
    const data = await res.json();
    if (res.ok) setProducts(data.products ?? []);
  }, []);

  const loadBudget = useCallback(() => {
    fetch("/api/budget/summary")
      .then((res) => res.json())
      .then((data) => setBudget(data))
      .catch(() => {
        // Non-critical card - leave hidden on failure
      });
  }, []);

  useEffect(() => {
    loadBudget();
    window.addEventListener("inventory-updated", loadBudget);
    return () => window.removeEventListener("inventory-updated", loadBudget);
  }, [loadBudget]);

  useEffect(() => {
    let active = true;
    fetch("/api/products")
      .then((res) => res.json())
      .then((data) => {
        if (active) setProducts(data.products ?? []);
      });
    fetch("/api/categories")
      .then((res) => res.json())
      .then((data) => {
        if (active) setCustomCategories(data.categories ?? []);
      })
      .catch(() => {
        // ignore - falls back to the predefined category list only
      });
    return () => {
      active = false;
    };
  }, []);

  // Keep each product's "in inventory" highlight in sync with changes made
  // elsewhere (Pantry removals, Shopping Trip's "+ Inventory"/undo) without
  // requiring a manual page refresh.
  useEffect(() => {
    function handleUpdate() {
      void loadProducts();
    }
    window.addEventListener("inventory-updated", handleUpdate);
    function handleStorage(e: StorageEvent) {
      if (e.key === "inventory-updated") handleUpdate();
    }
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("inventory-updated", handleUpdate);
      window.removeEventListener("storage", handleStorage);
    };
  }, [loadProducts]);

  // ─── Add new custom category (persisted server-side via /api/categories) ──
  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;

    const formatted = toTitleCase(trimmed);
    const allExisting = [...PRODUCT_CATEGORIES, ...customCategories, UNCATEGORIZED];
    if (allExisting.some((c) => c.toLowerCase() === formatted.toLowerCase())) {
      setError(`Category "${formatted}" already exists.`);
      return;
    }

    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: formatted }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error ?? "Failed to create category.");
      return;
    }

    setCustomCategories((prev) => [...prev, formatted]);
    setNewCategoryName("");
    setIsCreatingCategory(false);
  }

  // ─── Delete an empty custom category ───────────────────────────────────────
  async function handleDeleteCustomCategory(catToDelete: string) {
    const res = await fetch(`/api/categories/${encodeURIComponent(catToDelete)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error ?? "Failed to delete category.");
      return;
    }
    setCustomCategories((prev) => prev.filter((c) => c !== catToDelete));
  }

  // ─── Category change via PATCH /api/products/[id] ─────────────────────────
  const handleCategoryChange = useCallback(async (productId: string, newCategory: string) => {
    const categoryValue = newCategory === UNCATEGORIZED ? null : newCategory;
    setError(null);

    setProducts((prev) =>
      prev
        ? prev.map((p) => (p.id === productId ? { ...p, category: categoryValue } : p))
        : prev,
    );

    const res = await fetch(`/api/products/${productId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: categoryValue }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      setError(errData?.error ?? "Failed to update category.");
      await loadProducts();
    }
  }, [loadProducts]);

  // ─── Aisle/price inline edit via PATCH /api/products/[id] ─────────────────
  const handleFieldChange = useCallback(
    async (productId: string, field: "aisle" | "price", rawValue: string) => {
      setError(null);
      const value = field === "price" ? (rawValue === "" ? null : Number(rawValue)) : rawValue || null;

      setProducts((prev) =>
        prev ? prev.map((p) => (p.id === productId ? { ...p, [field]: value } : p)) : prev,
      );

      const res = await fetch(`/api/products/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        setError(errData?.error ?? `Failed to update ${field}.`);
        await loadProducts();
      }
    },
    [loadProducts],
  );

  // ─── Mark out of stock via DELETE /api/inventory/[productId] - the
  // reverse of handleAddToPantry, reusing the same endpoint Pantry's
  // "Remove" action already calls, so this doesn't touch the catalog row
  // itself, only its inventory_batches. ───────────────────────────────────
  async function handleRemoveFromPantry(productId: string) {
    setRemovingStockId(productId);
    setError(null);
    const res = await fetch(`/api/inventory/${productId}`, { method: "DELETE" });
    setRemovingStockId(null);
    if (!res.ok) {
      setError("Failed to mark as out of stock.");
      return;
    }
    await loadProducts();
    window.dispatchEvent(new CustomEvent("inventory-updated", { detail: { productId } }));
    localStorage.setItem("inventory-updated", String(Date.now()));
  }

  function toggleCategoryCollapse(category: string) {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }

  // ─── Drag event handlers (mirrors Inventory) ───────────────────────────────
  const handleDragStart = useCallback((e: React.DragEvent, item: Product) => {
    setDraggedItem(item);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", item.id);
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = "0.4";
    }
  }, []);

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    if (e.currentTarget instanceof HTMLElement) {
      e.currentTarget.style.opacity = "1";
    }
    setDraggedItem(null);
    setDragOverCategory(null);
    dragCounter.current.clear();
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent, category: string) => {
    e.preventDefault();
    const count = (dragCounter.current.get(category) ?? 0) + 1;
    dragCounter.current.set(category, count);
    if (count === 1) setDragOverCategory(category);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent, category: string) => {
    e.preventDefault();
    const count = (dragCounter.current.get(category) ?? 1) - 1;
    dragCounter.current.set(category, count);
    if (count <= 0) {
      dragCounter.current.delete(category);
      setDragOverCategory((prev) => (prev === category ? null : prev));
    }
  }, []);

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
      if (sourceCategory === targetCategory) return;

      handleCategoryChange(draggedItem.id, targetCategory);
      setDraggedItem(null);
    },
    [draggedItem, handleCategoryChange],
  );

  // Deleting a product cascades to its inventory_batches, so an in-stock
  // product's pantry quantity would otherwise vanish with only a generic
  // "delete permanently?" confirmation. The API blocks that by default
  // (409 + hasStock) - the first click surfaces the stronger warning here,
  // a second click with force=true proceeds anyway.
  async function handleDelete(id: string, force = false) {
    setDeletingId(id);
    const res = await fetch(`/api/products/${id}${force ? "?force=true" : ""}`, {
      method: "DELETE",
    });
    setDeletingId(null);

    if (res.status === 409 && !force) {
      const data = await res.json().catch(() => null);
      setDeleteWarning({ id, message: data?.error ?? "This product is currently in stock." });
      return;
    }

    setConfirmDeleteId(null);
    setDeleteWarning(null);
    if (res.ok) {
      try {
        window.dispatchEvent(new CustomEvent("inventory-updated", { detail: { productId: id } }));
        localStorage.setItem("inventory-updated", String(Date.now()));
      } catch {
        // ignore
      }
      await loadProducts();
    }
  }

  async function handleAddToPantry(productId: string) {
    setSavingId(productId);
    setError(null);

    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId,
        quantity: 1,
        unit: "ea",
      }),
    });

    setSavingId(null);

    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Failed to add");
      return;
    }

    setAddedId(productId);
    await loadProducts();
    window.dispatchEvent(new CustomEvent("inventory-updated", { detail: { productId } }));
    localStorage.setItem("inventory-updated", String(Date.now()));
  }

  const query = search.trim().toLowerCase();

  const existingAisles = useMemo(
    () =>
      products
        ? Array.from(new Set(products.map((p) => p.aisle).filter((a): a is string => !!a))).sort()
        : [],
    [products],
  );

  const filteredProducts = products
    ? products.filter((p) => {
      if (query && !p.name.toLowerCase().includes(query)) return false;
      return true;
    })
    : [];

  const grouped = products ? groupByCategory(filteredProducts) : [];
  const groupedMap = new Map(grouped);

  const allKnownCategories = [
    ...PRODUCT_CATEGORIES,
    ...customCategories.filter((c) => !(PRODUCT_CATEGORIES as readonly string[]).includes(c)),
    UNCATEGORIZED,
  ].sort((a, b) => a.localeCompare(b));

  // Same display logic as Inventory: while dragging, show every known
  // category (incl. empty ones) as a drop target; otherwise show
  // categories with items plus any empty custom categories the user made.
  const displayCategories: [string, Product[]][] = draggedItem
    ? allKnownCategories.map((cat) => [cat, groupedMap.get(cat) ?? []])
    : (() => {
      const displayed: [string, Product[]][] = [...grouped];
      for (const cat of customCategories) {
        if (!displayed.some(([name]) => name === cat)) {
          displayed.push([cat, []]);
        }
      }
      return displayed.sort(([a], [b]) => a.localeCompare(b));
    })();

  // Non-category sort modes drop the grouping/drag-and-drop UI entirely in
  // favor of one flat list - a "Price" or "Aisle" sort wouldn't make sense
  // split across category sections anyway.
  const sortedFlatProducts =
    sortMode === "category"
      ? []
      : [...filteredProducts]
          .map((p) => ({ ...p, name: toTitleCase(p.name) }))
          .sort((a, b) => {
            if (sortMode === "name") return a.name.localeCompare(b.name);
            if (sortMode === "price") return (a.price ?? Infinity) - (b.price ?? Infinity);
            return (a.aisle ?? "￿").localeCompare(b.aisle ?? "￿");
          });

  // Shared row markup for both the category-grouped view and the flat
  // sorted views - `draggable` is off for the flat views since there's no
  // category section to drop onto there, and `showCategoryTag` only makes
  // sense when the category itself isn't already the section header.
  function renderProductRow(p: Product, draggableRow: boolean, showCategoryTag: boolean) {
    return (
      <li
        key={p.id}
        draggable={draggableRow}
        onDragStart={draggableRow ? (e) => handleDragStart(e, p) : undefined}
        onDragEnd={draggableRow ? handleDragEnd : undefined}
        className={`group flex flex-wrap items-center gap-3 px-4 py-3 text-sm transition-colors ${
          draggedItem?.id === p.id
            ? "opacity-40"
            : p.inInventory
              ? "bg-accent-soft/40 hover:bg-accent-soft/60"
              : "hover:bg-surface-subtle/50"
        }`}
      >
        {/* Drag handle */}
        {draggableRow && (
          <span className="shrink-0 cursor-grab text-muted/40 transition-colors group-hover:text-muted active:cursor-grabbing">
            <GripIcon className="h-4 w-4" />
          </span>
        )}

        {/* Name, Store, Aisle & Price - min-w-40 keeps this from shrinking
            below a readable width on narrow screens; since the row is
            flex-wrap, the trailing action buttons wrap to their own line
            instead of squeezing the name down to a couple characters. */}
        <div className="min-w-40 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium text-foreground">{p.name}</span>
            <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
              {p.store}
            </span>
            {showCategoryTag && (
              <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
                {p.category ?? UNCATEGORIZED}
              </span>
            )}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <QuickEditPopover
              label={`Edit aisle for ${p.name}`}
              title="Click to edit aisle"
              popoverTitle="Aisle"
              value={p.aisle ?? ""}
              displayValue={p.aisle ? `Aisle ${p.aisle}` : null}
              unsetLabel="+ aisle"
              inputType="text"
              placeholder="e.g. A12"
              suggestions={existingAisles}
              onSave={(v) => handleFieldChange(p.id, "aisle", v)}
            />
            <QuickEditPopover
              label={`Edit price for ${p.name}`}
              title="Click to edit price"
              popoverTitle="Price ($)"
              value={p.price != null ? String(p.price) : ""}
              displayValue={p.price != null ? `$${p.price.toFixed(2)}` : null}
              unsetLabel="+ price"
              inputType="number"
              placeholder="0.00"
              onSave={(v) => handleFieldChange(p.id, "price", v)}
            />
          </div>
        </div>

        {/* Stock Action - bidirectional: adds via POST /api/inventory, or
            removes stock via DELETE /api/inventory/[productId] - reflects
            real inventory state across reloads/tabs, not just a session
            flag, except right after adding (addedId) before the refetch
            lands. */}
        {p.inInventory || addedId === p.id ? (
          <button
            type="button"
            onClick={() => handleRemoveFromPantry(p.id)}
            disabled={removingStockId === p.id}
            title="Click to mark as out of stock"
            className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent transition-colors hover:bg-warning-soft hover:text-warning disabled:opacity-50"
          >
            {removingStockId === p.id ? "Removing…" : "✓ In Inventory"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleAddToPantry(p.id)}
            disabled={savingId === p.id}
            className="shrink-0 rounded-full bg-accent-soft px-3.5 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
          >
            {savingId === p.id ? "Adding…" : "+ Add to Inventory"}
          </button>
        )}

        {/* Move-to-category popover - fallback for touch/keyboard users
            who can't drag-and-drop */}
        <CategoryMovePopover
          categories={allKnownCategories}
          current={p.category ?? UNCATEGORIZED}
          onSelect={(cat) => handleCategoryChange(p.id, cat)}
          label={`Move ${p.name} to a different category`}
        />

        {/* Delete button - permanently removes from the catalog
            (price/aisle history too), unlike Inventory's "Remove" which
            only clears quantity on hand - the warning text and distinct
            label make that difference explicit instead of reusing the
            same confirm copy as the non-destructive action. */}
        {deleteWarning?.id === p.id ? (
          <span className="flex w-full shrink-0 items-center justify-end gap-1.5 text-xs">
            <span className="font-medium text-warning">{deleteWarning.message}</span>
            <button
              onClick={() => handleDelete(p.id, true)}
              disabled={deletingId === p.id}
              className="shrink-0 rounded-lg bg-danger px-2.5 py-1 font-semibold text-white transition-colors hover:bg-danger/80 disabled:opacity-50"
            >
              {deletingId === p.id ? "…" : "Delete anyway"}
            </button>
            <button
              onClick={() => {
                setDeleteWarning(null);
                setConfirmDeleteId(null);
              }}
              className="shrink-0 rounded-lg border border-border px-2.5 py-1 font-semibold text-muted transition-colors hover:bg-surface-subtle"
            >
              Cancel
            </button>
          </span>
        ) : confirmDeleteId === p.id ? (
          <span className="flex shrink-0 items-center gap-1.5">
            <span className="text-xs font-medium text-danger">Delete permanently?</span>
            <button
              onClick={() => handleDelete(p.id)}
              disabled={deletingId === p.id}
              className="rounded-lg bg-danger px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-danger/80 disabled:opacity-50"
            >
              {deletingId === p.id ? "…" : "Delete"}
            </button>
            <button
              onClick={() => setConfirmDeleteId(null)}
              className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:bg-surface-subtle"
            >
              Cancel
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDeleteId(p.id)}
            title="Permanently delete this product from the catalog, including price history"
            aria-label={`Delete ${p.name}`}
            className="shrink-0 rounded-lg p-1.5 text-muted/40 transition-colors hover:bg-danger-soft hover:text-danger"
          >
            <TrashIcon className="h-4 w-4" />
          </button>
        )}
      </li>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {error && (
        <div className="mb-5 flex items-center justify-between rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger shadow-xs">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            title="Dismiss error"
            className="rounded-md p-1 hover:bg-danger/10"
          >
            ✕
          </button>
        </div>
      )}

      {/* Header - spend tiles sit to the right of the title on wide
          screens (off purchase_log, migration 0012, populated by every
          "log a purchase" write to POST /api/inventory) */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">All Products</h1>
          <p className="mt-1 text-sm text-muted">
            Your grocery catalog with store pricing, aisles, and categories.
            {draggedItem && (
              <span className="ml-1 text-accent font-medium">
                — Drop onto any category to move.
              </span>
            )}
          </p>
        </div>

        {budget && (budget.last7Days.count > 0 || budget.last30Days.count > 0) && (
          <div className="flex shrink-0 items-center gap-5 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-xs">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Last 7 Days</p>
              <p className="font-mono text-lg font-bold text-foreground">
                ${budget.last7Days.total.toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Last 30 Days</p>
              <p className="font-mono text-lg font-bold text-foreground">
                ${budget.last30Days.total.toFixed(2)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Inline Create Category Form */}
      {isCreatingCategory && (
        <form
          onSubmit={handleAddCategory}
          className="mb-6 rounded-2xl border border-accent/30 bg-accent-soft/20 p-4 shadow-xs"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <label
                htmlFor="new-category-input"
                className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1"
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
                className="w-full rounded-xl border border-border bg-card px-3.5 py-2 text-sm text-foreground shadow-xs placeholder:text-muted/60 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>
            <div className="flex items-center gap-2 pt-2 sm:pt-4">
              <button
                type="submit"
                disabled={!newCategoryName.trim()}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover disabled:opacity-50"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCreatingCategory(false);
                  setNewCategoryName("");
                }}
                className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-muted hover:bg-surface-subtle"
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Toolbar: search + primary actions in one row */}
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center">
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
            placeholder="Search products by name…"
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

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsCreatingCategory((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-2.5 text-sm font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover"
          >
            <span className="text-sm leading-none">+</span>
            <span>New Category</span>
          </button>

          <Link
            href="/scan"
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2.5 text-sm font-semibold text-foreground shadow-xs transition-all hover:bg-surface-subtle"
          >
            <span className="text-sm leading-none">+</span>
            <span>Add / Scan Product</span>
          </Link>

          <Link
            href="/aliases"
            title="Fold near-duplicate ingredient/product names together"
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2.5 text-sm font-semibold text-foreground shadow-xs transition-all hover:bg-surface-subtle"
          >
            Manage Aliases
          </Link>
        </div>
      </div>

      {/* Sort control */}
      {products && products.length > 0 && (
        <div className="mb-6 flex items-center justify-end">
          <Select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="w-44"
          >
            <option value="category">Sort: Category</option>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="price">Sort: Price</option>
            <option value="aisle">Sort: Aisle</option>
          </Select>
        </div>
      )}

      {/* Loading Skeleton */}
      {products === null && (
        <div className="relative">
          <div className="pointer-events-none animate-pulse space-y-5 opacity-40 blur-[1px]">
            {[1, 2].map((section) => (
              <div key={section}>
                <div className="mb-2.5 h-4 w-40 rounded bg-surface-subtle" />
                <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="h-14 px-4 py-3" />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <LoadingMessages messages={CATALOG_LOADING_MESSAGES} className={OVERLAY_CLASSNAME} />
          </div>
        </div>
      )}

      {/* Empty State */}
      {products && products.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center">
          <p className="text-sm text-muted">No products saved in your catalog yet.</p>
          <Link
            href="/scan"
            className="mt-4 inline-block rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover"
          >
            Scan or Enter First Product
          </Link>
        </div>
      )}

      {/* Categorized Catalog Sections */}
      {products !== null && sortMode === "category" && displayCategories.length > 0 && (
        <div className="space-y-6">
          {displayCategories.map(([category, items]) => {
            const isDragTarget =
              dragOverCategory === category &&
              (draggedItem?.category ?? UNCATEGORIZED) !== category;
            const isCustom = customCategories.includes(category);
            const isCollapsed = collapsedCategories.has(category);

            return (
              <section
                key={category}
                onDragEnter={(e) => handleDragEnter(e, category)}
                onDragLeave={(e) => handleDragLeave(e, category)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, category)}
              >
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={() => toggleCategoryCollapse(category)}
                    className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-muted hover:text-foreground"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={`h-3.5 w-3.5 shrink-0 transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                    <h2>{category}</h2>
                  </button>
                  <div className="flex items-center gap-2">
                    {isCustom && items.length === 0 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomCategory(category)}
                        title="Delete empty category"
                        className="text-xs text-muted/60 hover:text-danger"
                      >
                        Remove category
                      </button>
                    )}
                    <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                      {items.length}
                    </span>
                  </div>
                </div>

                {!isCollapsed && (
                <ul
                  className={`divide-y divide-border overflow-hidden rounded-2xl border-2 bg-card shadow-xs transition-all duration-200 ${
                    isDragTarget ? "border-accent bg-accent-soft/30 ring-2 ring-accent/20" : "border-border"
                  } ${items.length === 0 ? "min-h-[56px]" : ""}`}
                >
                  {items.length === 0 && (
                    <li className="flex items-center justify-center px-4 py-4 text-sm text-muted italic">
                      {draggedItem
                        ? `Drop here to move to ${category}`
                        : "No products in this category yet. Drag items here!"}
                    </li>
                  )}
                  {items.map((p) => renderProductRow(p, true, false))}
                </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Flat Sorted List - shown instead of category grouping when a
          Name/Price/Aisle sort is active */}
      {products !== null && sortMode !== "category" && sortedFlatProducts.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border-2 border-border bg-card shadow-xs">
          {sortedFlatProducts.map((p) => renderProductRow(p, false, true))}
        </ul>
      )}

      {/* No Search Matches */}
      {products && products.length > 0 && grouped.length === 0 && !draggedItem && (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted">No products match your filter criteria.</p>
          <button
            type="button"
            onClick={() => setSearch("")}
            className="mt-3 text-xs font-semibold text-accent hover:underline"
          >
            Clear filters
          </button>
        </div>
      )}
    </main>
  );
}
