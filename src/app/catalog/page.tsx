"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PRODUCT_CATEGORIES } from "@/lib/inventory/productCategories";
import { toTitleCase } from "@/lib/format/titleCase";

const UNCATEGORIZED = "Uncategorized";

type Product = {
  id: string;
  name: string;
  store: "Walmart" | "HEB";
  aisle: string | null;
  price: number | null;
  category: string | null;
  last_updated: string;
};

function groupByCategory(products: Product[]): [string, Product[]][] {
  // Deduplicate products with the same name and store
  const dedupedMap = new Map<string, Product>();
  for (const p of products) {
    const formattedName = toTitleCase(p.name);
    const key = `${p.store}||${formattedName.toLowerCase()}`;
    const existing = dedupedMap.get(key);
    if (!existing) {
      dedupedMap.set(key, { ...p, name: formattedName });
    } else {
      if ((!existing.price && p.price != null) || (!existing.aisle && p.aisle)) {
        dedupedMap.set(key, { ...p, name: formattedName });
      }
    }
  }

  const groups = new Map<string, Product[]>();
  for (const p of dedupedMap.values()) {
    const key = p.category ?? UNCATEGORIZED;
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }

  const ordered: [string, Product[]][] = [];
  for (const category of PRODUCT_CATEGORIES) {
    const group = groups.get(category);
    if (group) {
      group.sort((a, b) => a.name.localeCompare(b.name));
      ordered.push([category, group]);
    }
  }
  const uncategorized = groups.get(UNCATEGORIZED);
  if (uncategorized) {
    uncategorized.sort((a, b) => a.name.localeCompare(b.name));
    ordered.push([UNCATEGORIZED, uncategorized]);
  }
  return ordered;
}

export default function CatalogPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [search, setSearch] = useState("");
  const [storeFilter, setStoreFilter] = useState<"all" | "Walmart" | "HEB">("all");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [addingId, setAddingId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("ea");
  const [expiryDate, setExpiryDate] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadProducts = useCallback(async () => {
    const res = await fetch("/api/products");
    const data = await res.json();
    if (res.ok) setProducts(data.products ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/products")
      .then((res) => res.json())
      .then((data) => {
        if (active) setProducts(data.products ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleDelete(id: string) {
    setDeletingId(id);
    const res = await fetch(`/api/products/${id}`, { method: "DELETE" });
    setDeletingId(null);
    setConfirmDeleteId(null);
    if (res.ok) await loadProducts();
  }

  async function handleUpdateCategory(id: string, newCategory: string) {
    const res = await fetch(`/api/products/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: newCategory || null }),
    });
    if (res.ok) {
      await loadProducts();
    }
  }

  function openAdd(id: string) {
    setAddingId(id);
    setQuantity("1");
    setUnit("ea");
    setExpiryDate("");
    setError("");
    setAddedId(null);
  }

  async function handleAddToPantry(productId: string) {
    setSavingId(productId);
    setError("");

    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId,
        quantity: parseFloat(quantity),
        unit,
        expiryDate: expiryDate || null,
      }),
    });

    setSavingId(null);

    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Failed to add");
      return;
    }

    setAddingId(null);
    setAddedId(productId);
  }

  const query = search.trim().toLowerCase();
  const filteredProducts = products
    ? products.filter((p) => {
        if (storeFilter !== "all" && p.store !== storeFilter) return false;
        if (query && !p.name.toLowerCase().includes(query)) return false;
        return true;
      })
    : [];

  const grouped = products ? groupByCategory(filteredProducts) : [];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Products</h1>
          <p className="mt-1 text-sm text-muted">
            Your grocery catalog with store pricing, aisles, and categories.
          </p>
        </div>

        <Link
          href="/products"
          className="inline-flex items-center justify-center gap-1.5 self-start rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover sm:self-auto"
        >
          + Add / Scan Product
        </Link>
      </div>

      {/* Search & Store Filter */}
      {products && products.length > 0 && (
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
              placeholder="Search products by name…"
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

          <div className="inline-flex self-start rounded-full border border-border bg-card p-1 shadow-xs sm:self-auto">
            {(["all", "Walmart", "HEB"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStoreFilter(s)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  storeFilter === s
                    ? "bg-accent text-accent-foreground shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {s === "all" ? "All Stores" : s}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {products === null && (
        <div className="animate-pulse space-y-5">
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
      )}

      {/* Empty State */}
      {products && products.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center">
          <p className="text-sm text-muted">No products saved in your catalog yet.</p>
          <Link
            href="/products"
            className="mt-4 inline-block rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-foreground shadow-xs hover:bg-accent-hover"
          >
            Scan or Enter First Product
          </Link>
        </div>
      )}

      {/* Categorized Catalog Sections */}
      {products !== null && grouped.length > 0 && (
        <div className="space-y-6">
          {grouped.map(([category, items]) => (
            <section key={category}>
              <div className="mb-2.5 flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">
                  {category}
                </h2>
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                  {items.length}
                </span>
              </div>

              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
                {items.map((p) => (
                  <li key={p.id} className="px-4 py-3 transition-colors hover:bg-surface-subtle/30">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      {/* Left: Product Name & Metadata */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground text-sm">{p.name}</span>
                          <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
                            {p.store}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span>{p.aisle ? `Aisle ${p.aisle}` : "No aisle"}</span>
                          <span>·</span>
                          <span className="font-mono font-semibold text-foreground">
                            {p.price != null ? `$${p.price.toFixed(2)}` : "No price"}
                          </span>
                        </div>
                      </div>

                      {/* Right: Category Picker + Actions */}
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={p.category ?? ""}
                          onChange={(e) => handleUpdateCategory(p.id, e.target.value)}
                          className="max-w-[165px] rounded-full border border-border bg-surface-subtle/70 px-3 py-1 text-xs font-medium text-foreground focus:border-accent focus:outline-none"
                          title="Change category"
                        >
                          <option value="">Uncategorized</option>
                          {PRODUCT_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>

                        {addedId === p.id && (
                          <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent">
                            ✓ Stocked
                          </span>
                        )}

                        {addingId !== p.id && (
                          <button
                            onClick={() => openAdd(p.id)}
                            className="rounded-full bg-accent-soft px-3.5 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-foreground"
                          >
                            + Add to Inventory
                          </button>
                        )}

                        {confirmDeleteId === p.id ? (
                          <span className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleDelete(p.id)}
                              disabled={deletingId === p.id}
                              className="rounded-full bg-danger px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {deletingId === p.id ? "…" : "Confirm"}
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 text-xs text-muted hover:text-foreground"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(p.id)}
                            title="Delete product"
                            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Add-to-Inventory Drawer */}
                    {addingId === p.id && (
                      <div className="mt-3 flex flex-wrap items-end gap-2.5 rounded-xl border border-border bg-surface-subtle/50 p-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-muted">
                            Qty
                          </label>
                          <input
                            value={quantity}
                            onChange={(e) => setQuantity(e.target.value)}
                            type="number"
                            step="any"
                            min="0"
                            placeholder="1"
                            className="w-20 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground"
                            required
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-muted">
                            Unit
                          </label>
                          <input
                            value={unit}
                            onChange={(e) => setUnit(e.target.value)}
                            placeholder="ea, g, cup"
                            className="w-28 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground"
                            required
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-muted">
                            Expiry (Optional)
                          </label>
                          <input
                            value={expiryDate}
                            onChange={(e) => setExpiryDate(e.target.value)}
                            type="date"
                            className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground"
                          />
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            onClick={() => handleAddToPantry(p.id)}
                            disabled={savingId === p.id}
                            className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-foreground hover:bg-accent-hover disabled:opacity-50"
                          >
                            {savingId === p.id ? "Adding…" : "Confirm Stock"}
                          </button>
                          <button
                            onClick={() => setAddingId(null)}
                            className="px-2 py-1.5 text-xs font-medium text-muted hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </div>
                        {error && <p className="w-full text-xs font-medium text-danger">{error}</p>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* No Search Matches */}
      {products && products.length > 0 && grouped.length === 0 && (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted">No products match your filter criteria.</p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setStoreFilter("all");
            }}
            className="mt-3 text-xs font-semibold text-accent hover:underline"
          >
            Clear filters
          </button>
        </div>
      )}
    </main>
  );
}
