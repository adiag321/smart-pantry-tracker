"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TrashIcon } from "@/components/TrashIcon";

type Alias = {
  token: string;
  display_name: string | null;
  created_at: string;
};

// Admin view for the ingredient_aliases table (matching logic in
// src/lib/inventory/ingredientAliases.ts) - previously only reachable by
// calling the API directly. A token is a whole-word match (case-insensitive,
// optional trailing "s") that folds a near-duplicate ingredient/product
// name into a canonical one; display_name overrides which contributing
// name wins when shown, if the default "longest name wins" isn't right.
export default function AliasesPage() {
  const [aliases, setAliases] = useState<Alias[] | null>(null);
  const [token, setToken] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deletingToken, setDeletingToken] = useState<string | null>(null);
  const [confirmToken, setConfirmToken] = useState<string | null>(null);

  function load() {
    fetch("/api/ingredient-aliases")
      .then((res) => res.json())
      .then((data) => setAliases(data.aliases ?? []));
  }

  useEffect(load, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/ingredient-aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim(), displayName: displayName.trim() || undefined }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Failed to save alias");
        return;
      }
      setToken("");
      setDisplayName("");
      load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(aliasToken: string) {
    setDeletingToken(aliasToken);
    try {
      const res = await fetch(`/api/ingredient-aliases/${encodeURIComponent(aliasToken)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setAliases((prev) => (prev ? prev.filter((a) => a.token !== aliasToken) : prev));
      }
    } finally {
      setDeletingToken(null);
      setConfirmToken(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      <Link
        href="/catalog"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-foreground"
      >
        ← Back to All Products
      </Link>

      <div className="mb-6">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">Ingredient Aliases</h1>
        <p className="mt-1 text-sm text-muted">
          Fold near-duplicate ingredient and product names together (e.g. &quot;Fried Onions&quot; → &quot;Onion&quot;)
          so they match as the same thing across Pantry, Catalog, Recipes, and Shopping Trip.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="mb-6 flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-xs sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <label htmlFor="alias-token" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Token (whole-word match)
          </label>
          <input
            id="alias-token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="e.g. onion"
            className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
            required
          />
        </div>
        <div className="flex-1">
          <label htmlFor="alias-display" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Display Name (optional)
          </label>
          <input
            id="alias-display"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Leave blank to use the longest match"
            className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </div>
        <button
          type="submit"
          disabled={saving || !token.trim()}
          className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover disabled:opacity-50"
        >
          {saving ? "Saving…" : "Add Alias"}
        </button>
      </form>

      {error && (
        <div className="mb-5 rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger">
          {error}
        </div>
      )}

      {aliases === null && (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted">
          Loading…
        </div>
      )}

      {aliases && aliases.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border-strong bg-card/50 p-10 text-center text-sm text-muted">
          No aliases yet. Add one above to start folding near-duplicate names together.
        </div>
      )}

      {aliases && aliases.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card shadow-xs">
          {aliases.map((alias) => (
            <li key={alias.token} className="flex items-center justify-between gap-3 px-5 py-3.5">
              <div className="min-w-0">
                <span className="font-mono text-sm font-semibold text-foreground">{alias.token}</span>
                {alias.display_name && (
                  <span className="ml-2 text-xs text-muted">→ displays as &quot;{alias.display_name}&quot;</span>
                )}
              </div>
              {confirmToken === alias.token ? (
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="text-xs font-medium text-danger">Delete?</span>
                  <button
                    type="button"
                    onClick={() => handleDelete(alias.token)}
                    disabled={deletingToken === alias.token}
                    className="rounded-lg bg-danger px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-danger/80 disabled:opacity-50"
                  >
                    {deletingToken === alias.token ? "…" : "Delete"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmToken(null)}
                    className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:bg-surface-subtle"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmToken(alias.token)}
                  aria-label={`Delete alias ${alias.token}`}
                  title="Delete alias"
                  className="shrink-0 rounded-lg p-1.5 text-muted/40 transition-colors hover:bg-danger-soft hover:text-danger"
                >
                  <TrashIcon className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
