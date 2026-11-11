"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PRODUCT_CATEGORIES } from "@/lib/inventory/productCategories";
import { toTitleCase } from "@/lib/format/titleCase";

const UNCATEGORIZED = "Uncategorized";

type Batch = {
  batch_id: string;
  product_id: string;
  quantity_remaining: number;
  unit: string;
  purchase_date: string;
  expiry_date: string | null;
  useSoon: boolean;
  products: { name: string; store: "Walmart" | "HEB"; category: string | null } | null;
};

type AggregatedItem = {
  product_id: string;
  name: string;
  category: string | null;
  useSoon: boolean;
};

function aggregateByProduct(batches: Batch[]): AggregatedItem[] {
  const map = new Map<string, AggregatedItem>();
  for (const b of batches) {
    const rawName = b.products?.name ?? "Unknown product";
    const formattedName = toTitleCase(rawName);
    const key = formattedName.toLowerCase();

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        product_id: b.product_id,
        name: formattedName,
        category: b.products?.category ?? null,
        useSoon: b.useSoon,
      });
    } else {
      if (b.useSoon) existing.useSoon = true;
      if (!existing.category && b.products?.category) {
        existing.category = b.products.category;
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

  const ordered: [string, AggregatedItem[]][] = [];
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

export default function PantryPage() {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [search, setSearch] = useState("");
  const [onlySoon, setOnlySoon] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/pantry")
      .then((res) => res.json())
      .then((data) => {
        if (active) setBatches(data.batches ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  const allItems = batches ? aggregateByProduct(batches) : null;
  const expiringCount = allItems ? allItems.filter((i) => i.useSoon).length : 0;
  const query = search.trim().toLowerCase();

  const filteredItems = allItems
    ? allItems.filter((item) => {
        if (onlySoon && !item.useSoon) return false;
        if (query && !item.name.toLowerCase().includes(query)) return false;
        return true;
      })
    : null;

  const grouped = filteredItems ? groupByCategory(filteredItems) : [];
  const totalCount = allItems ? allItems.length : 0;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Page Header */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Inventory</h1>
          <p className="mt-1 text-sm text-muted">
            Ingredients currently on hand, organized by category.
          </p>
        </div>

        {allItems && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-xs">
              <span className="h-2 w-2 rounded-full bg-accent" />
              {totalCount} {totalCount === 1 ? "ingredient" : "ingredients"}
            </span>
            {expiringCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlySoon((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  onlySoon
                    ? "bg-warning text-white shadow-xs"
                    : "border border-warning/30 bg-warning-soft text-warning hover:opacity-90"
                }`}
              >
                <span>Expiring soon ({expiringCount})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Search Bar */}
      {allItems && allItems.length > 0 && (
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
            placeholder="Search inventory ingredients…"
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
      )}

      {/* Loading Skeleton */}
      {batches === null && (
        <div className="flex flex-col gap-6">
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
      )}

      {/* Categorized List Sections */}
      {batches !== null && grouped.length > 0 && (
        <div className="flex flex-col gap-6">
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
                {items.map((item) => (
                  <li
                    key={item.product_id}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-surface-subtle/50"
                  >
                    <span className="font-medium text-foreground">{item.name}</span>
                    {item.useSoon && (
                      <span className="shrink-0 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning">
                        Soon
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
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
            Log groceries from your Products catalog or scan a barcode to start tracking what&apos;s in your kitchen.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link
              href="/products"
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
            No ingredients match{query ? ` "${search}"` : ""}{onlySoon ? " with expiring soon status" : ""}.
          </p>
          {(search || onlySoon) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setOnlySoon(false);
              }}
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
