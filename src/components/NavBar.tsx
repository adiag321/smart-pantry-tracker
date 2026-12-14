"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "./ThemeToggle";
import {
  HomeIcon,
  InventoryIcon,
  MealPlanIcon,
  ShoppingTripIcon,
  RecipesIcon,
  ProductsIcon,
  ScanIcon,
} from "./NavIcons";

const PRIMARY_LINKS = [
  { href: "/home", label: "Home", mobileLabel: "Home", Icon: HomeIcon },
  { href: "/pantry", label: "Inventory", mobileLabel: "Inventory", Icon: InventoryIcon },
  { href: "/meal-plan", label: "Meal Plan", mobileLabel: "Plan", Icon: MealPlanIcon },
  { href: "/shopping-trip", label: "Shopping Trip", mobileLabel: "Trip", Icon: ShoppingTripIcon },
  { href: "/recipes", label: "Recipes", mobileLabel: "Recipes", Icon: RecipesIcon },
  { href: "/catalog", label: "All Products", mobileLabel: "Products", Icon: ProductsIcon },
];

// Scan isn't a desktop nav pill (it lives in the header's quick-action
// slot instead), but on mobile that header slot disappears, so without
// this it has no entry point at all in the mobile dock.
const MOBILE_LINKS = [
  ...PRIMARY_LINKS,
  { href: "/scan", label: "Scan", mobileLabel: "Scan", Icon: ScanIcon },
];

export function NavBar() {
  const pathname = usePathname();
  if (pathname.startsWith("/login")) return null;

  const isScanActive = pathname === "/scan";

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border/80 bg-card/85 backdrop-blur-md">
        {/* Fixed height (matches --app-header-h in globals.css) so sticky
            content below can line up with it on every screen size. */}
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand Logo */}
          <Link
            href="/home"
            className="flex shrink-0 items-center gap-2.5 text-foreground transition-opacity hover:opacity-90"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-2xl bg-accent text-accent-foreground shadow-xs">
              <InventoryIcon className="h-4.5 w-4.5" />
            </span>
            <span className="font-serif text-lg font-semibold tracking-tight">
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
                  aria-label={label}
                  title={label}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-all xl:px-3.5 ${
                    active
                      ? "bg-card text-foreground shadow-xs ring-1 ring-border/60"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? "text-accent" : ""}`} />
                  {/* Labels need ~1030px; between md and lg the pills are
                      icon-only so the header doesn't overflow the viewport. */}
                  <span className="hidden lg:inline">{label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Utilities: Quick Scan + Theme Toggle */}
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/scan"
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
        <div className="grid grid-cols-7">
          {MOBILE_LINKS.map(({ href, mobileLabel, Icon }) => {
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
