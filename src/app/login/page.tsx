"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ThemeToggle } from "@/components/ThemeToggle";

const FEATURES = ["Pantry", "Meal Plan", "Shopping Trip"];

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      if (!res.ok) {
        setError("Incorrect password. Please try again.");
        setLoading(false);
        return;
      }

      router.push(searchParams.get("redirectTo") ?? "/home");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-7 flex flex-col items-center text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-3xl bg-accent text-accent-foreground shadow-md">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-7 w-7"
          >
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M4 10h16M9 3v7M9 21v-7" />
          </svg>
        </div>
        <h1 className="font-serif text-4xl font-semibold tracking-tight text-foreground">
          Inventory<span className="text-accent">+</span>
        </h1>
        <p className="mt-2 max-w-[22rem] text-sm text-muted">
          Smart kitchen inventory, weekly meal planning &amp; aisle-sorted shopping trips - all in one calm place.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
          {FEATURES.map((f) => (
            <span
              key={f}
              className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent"
            >
              {f}
            </span>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-6 shadow-sm"
      >
        <div>
          <label
            htmlFor="login-password"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted"
          >
            Access Password
          </label>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter workspace password"
              className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 pr-16 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
              autoFocus
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute inset-y-0 right-2 flex items-center px-2 text-xs font-medium text-muted hover:text-foreground"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="mt-1 flex w-full items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover disabled:opacity-50"
        >
          {loading ? "Unlocking…" : "Unlock Kitchen"}
        </button>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      {/* Soft decorative glow - purely cosmetic, sits behind the card */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[36rem] w-[36rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/10 blur-3xl"
      />
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
