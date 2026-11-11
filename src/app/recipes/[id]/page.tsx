"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";

type Recipe = {
  id: string;
  title: string;
  source_url: string | null;
  instructions: string;
  recipe_ingredients: {
    id: string;
    standardized_name: string;
    required_quantity: number;
    unit: string;
  }[];
};

type CookResult = {
  ingredient: string;
  status: "deducted" | "no_product_match" | "no_inventory" | "unit_mismatch" | "insufficient";
  detail?: string;
};

type ShoppingItem = {
  ingredient: string;
  neededQuantity: number;
  unit: string | null;
  store: "Walmart" | "HEB" | null;
  aisle: string | null;
  price: number | null;
};

const STATUS_LABEL: Record<CookResult["status"], string> = {
  deducted: "Deducted from inventory",
  no_product_match: "No matching product",
  no_inventory: "Out of stock",
  unit_mismatch: "Unit mismatch",
  insufficient: "Insufficient stock",
};

function RecipeDetailContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [cookResults, setCookResults] = useState<CookResult[] | null>(null);
  const [shoppingList, setShoppingList] = useState<Record<string, ShoppingItem[]> | null>(null);
  const [loading, setLoading] = useState<"cook" | "list" | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/recipes/${id}`)
      .then((res) => res.json())
      .then((data) => {
        if (active) setRecipe(data.recipe ?? null);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function handleCook() {
    setLoading("cook");
    setCookResults(null);
    const res = await fetch(`/api/recipes/${id}/cook`, { method: "POST" });
    const data = await res.json();
    setLoading(null);
    if (res.ok) setCookResults(data.results ?? []);
  }

  async function handleShoppingList() {
    setLoading("list");
    setShoppingList(null);
    const res = await fetch(`/api/recipes/${id}/shopping-list`);
    const data = await res.json();
    setLoading(null);
    if (res.ok) setShoppingList(data.groupedByStore ?? {});
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      <Link
        href="/recipes"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-foreground"
      >
        ← Back to Recipes
      </Link>

      {recipe && (
        <>
          {/* Hero Recipe Card */}
          <article className="mb-6 overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
            <div className="border-b border-border p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  {recipe.title}
                </h1>
                {recipe.source_url && (
                  <a
                    href={recipe.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-medium text-muted transition-colors hover:text-foreground"
                  >
                    Original source ↗
                  </a>
                )}
              </div>
            </div>

            <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-5">
              {recipe.recipe_ingredients.length > 0 && (
                <div className="md:col-span-2">
                  <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
                    Ingredients ({recipe.recipe_ingredients.length})
                  </h2>
                  <ul className="space-y-2 text-sm text-foreground">
                    {recipe.recipe_ingredients.map((i) => (
                      <li key={i.id} className="flex items-baseline gap-2.5">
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

              {recipe.instructions && (
                <div className="md:col-span-3">
                  <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
                    Instructions
                  </h2>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-muted">
                    {recipe.instructions}
                  </p>
                </div>
              )}
            </div>
          </article>

          {/* Action Buttons */}
          <div className="mb-6 flex flex-col gap-3 sm:flex-row">
            <button
              onClick={handleCook}
              disabled={loading !== null}
              className="flex-1 rounded-2xl bg-accent px-5 py-3 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover disabled:opacity-50"
            >
              {loading === "cook" ? "Deducting Ingredients…" : "Cook This Recipe (Deduct Inventory)"}
            </button>
            <button
              onClick={handleShoppingList}
              disabled={loading !== null}
              className="flex-1 rounded-2xl border border-border bg-card px-5 py-3 text-sm font-semibold text-foreground shadow-xs transition-all hover:border-border-strong hover:bg-surface-subtle disabled:opacity-50 sm:flex-initial"
            >
              {loading === "list" ? "Calculating…" : "Check Shopping List"}
            </button>
          </div>
        </>
      )}

      {/* Cook Results */}
      {cookResults && (
        <section className="mb-6 overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          <div className="border-b border-border px-5 py-3.5">
            <h2 className="text-base font-semibold text-foreground">Inventory Deduction Summary</h2>
          </div>
          <ul className="divide-y divide-border text-sm">
            {cookResults.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="font-medium text-foreground">{r.ingredient}</span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    r.status === "deducted"
                      ? "bg-accent-soft text-accent"
                      : "bg-warning-soft text-warning"
                  }`}
                >
                  {STATUS_LABEL[r.status]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Shopping List */}
      {shoppingList && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-xs">
          <h2 className="mb-4 text-base font-semibold text-foreground">Missing Ingredients</h2>
          {Object.keys(shoppingList).length === 0 ? (
            <div className="rounded-xl bg-accent-soft/60 p-4 text-center text-sm font-medium text-accent">
              Everything needed for this recipe is already in stock!
            </div>
          ) : (
            <div className="space-y-5">
              {Object.entries(shoppingList).map(([store, items]) => {
                const priced = items.filter((item) => item.price != null);
                const subtotal = priced.reduce((sum, item) => sum + (item.price ?? 0), 0);
                return (
                  <div key={store}>
                    <div className="mb-2 flex items-baseline justify-between px-1">
                      <h3 className="text-sm font-semibold text-foreground">{store}</h3>
                      {priced.length > 0 && (
                        <span className="font-mono text-xs text-muted">
                          est. ${subtotal.toFixed(2)}
                          {priced.length < items.length
                            ? ` (+${items.length - priced.length} unpriced)`
                            : ""}
                        </span>
                      )}
                    </div>
                    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-subtle/40 text-sm">
                      {items.map((item, i) => (
                        <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                          <span className="font-medium text-foreground">
                            {item.neededQuantity.toFixed(2)} {item.unit || ""} {item.ingredient}
                          </span>
                          <span className="font-mono text-xs text-muted">
                            {item.aisle || "aisle unknown"}
                            {item.price != null ? ` · $${item.price.toFixed(2)}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </main>
  );
}

export default function RecipeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-5xl px-4 py-8 text-sm text-muted sm:px-6">
          Loading recipe…
        </main>
      }
    >
      <RecipeDetailContent params={params} />
    </Suspense>
  );
}
