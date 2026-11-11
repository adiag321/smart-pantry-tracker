"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SVGProps } from "react";
import { ThemeToggle } from "./ThemeToggle";

function InventoryIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M4 10h16M9 3v7M9 21v-7" />
    </svg>
  );
}

function MealPlanIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="3" y="4.5" width="18" height="16" rx="2" />
      <path d="M3 9.5h18M8 3v3M16 3v3" />
      <path d="M7.5 13.5h2M7.5 17h2M11 13.5h2M11 17h2M14.5 13.5h2" />
    </svg>
  );
}

function ShoppingTripIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M3 4h2l2.2 11.5a2 2 0 0 0 2 1.6h7.1a2 2 0 0 0 2-1.6L20 8H6.2" />
      <circle cx="9" cy="20" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="17" cy="20" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

function RecipesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 5.5A2 2 0 0 1 6 3.5h10a2 2 0 0 1 2 2V21l-5-2.5L8 21V5.5" />
      <path d="M8 5.5V21" />
    </svg>
  );
}

function ProductsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M12.6 3.4 20 10.8a2 2 0 0 1 0 2.8l-6.4 6.4a2 2 0 0 1-2.8 0L4.4 13.6A2 2 0 0 1 4 12.2V5a1.6 1.6 0 0 1 1.6-1.6H12.2c.5 0 1 .2 1.4.6Z" />
      <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ScanIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 7V5a1 1 0 0 1 1-1h2M4 17v2a1 1 0 0 0 1 1h2M20 7V5a1 1 0 0 0-1-1h-2M20 17v2a1 1 0 0 1-1 1h-2" />
      <path d="M7 9v6M10.5 9v6M14 9v6M17 9v6" />
    </svg>
  );
}

const PRIMARY_LINKS = [
  { href: "/pantry", label: "Inventory", mobileLabel: "Inventory", Icon: InventoryIcon },
  { href: "/meal-plan", label: "Meal Plan", mobileLabel: "Plan", Icon: MealPlanIcon },
  { href: "/shopping-trip", label: "Shopping Trip", mobileLabel: "Trip", Icon: ShoppingTripIcon },
  { href: "/recipes", label: "Recipes", mobileLabel: "Recipes", Icon: RecipesIcon },
  { href: "/catalog", label: "Products", mobileLabel: "Products", Icon: ProductsIcon },
];

export function NavBar() {
  const pathname = usePathname();
  if (pathname.startsWith("/login")) return null;

  const isScanActive = pathname === "/products" || pathname.startsWith("/products/");

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border/80 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand Logo */}
          <Link
            href="/pantry"
            className="flex shrink-0 items-center gap-2 font-semibold tracking-tight text-foreground transition-opacity hover:opacity-90"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-accent-foreground shadow-xs">
              <InventoryIcon className="h-4.5 w-4.5" />
            </span>
            <span className="text-base font-bold">
              Inventory<span className="text-accent">+</span>
            </span>
          </Link>

          {/* Desktop Navigation Pills */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-1 rounded-full border border-border bg-surface-subtle/70 p-1 md:flex"
          >
            {PRIMARY_LINKS.map(({ href, label, Icon }) => {
              const active =
                href === "/pantry"
                  ? pathname === "/pantry"
                  : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-all ${
                    active
                      ? "bg-card text-foreground shadow-xs ring-1 ring-border/60"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? "text-accent" : ""}`} />
                  {label}
                </Link>
              );
            })}
          </nav>

          {/* Right Utilities: Quick Scan + Theme Toggle */}
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/products"
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all sm:text-sm ${
                isScanActive
                  ? "bg-accent text-accent-foreground shadow-xs"
                  : "border border-border bg-surface-subtle text-foreground hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
              }`}
            >
              <ScanIcon className="h-4 w-4 shrink-0" />
              <span>Scan</span>
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Mobile Bottom Dock Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-card/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="grid grid-cols-5">
          {PRIMARY_LINKS.map(({ href, mobileLabel, Icon }) => {
            const active =
              href === "/pantry"
                ? pathname === "/pantry"
                : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={`flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors ${
                  active ? "text-accent" : "text-muted hover:text-foreground"
                }`}
              >
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                    active ? "bg-accent-soft text-accent" : ""
                  }`}
                >
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <span className="truncate">{mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
