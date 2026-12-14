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

function RecipeDetailContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [recipe, setRecipe] = useState<Recipe | null>(null);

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

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      <Link
        href="/recipes"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-foreground"
      >
        ← Back to Recipes
      </Link>

      {recipe && (
        <article className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          <div className="border-b border-border p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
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
                      <span>{i.standardized_name}</span>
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
        <main className="mx-auto w-full max-w-6xl px-4 py-8 text-sm text-muted sm:px-6">
          Loading recipe…
        </main>
      }
    >
      <RecipeDetailContent params={params} />
    </Suspense>
  );
}
