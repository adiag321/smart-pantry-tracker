import type { SelectHTMLAttributes } from "react";

type SelectVariant = "field" | "inline";

// Wraps native <select> with a consistent custom chevron so every dropdown
// in the app shares one look instead of each page hand-rolling its own
// (or falling back to the inconsistent native browser arrow). "field" is
// for full-size form selects (scan, meal-plan, shopping-trip); "inline" is
// for compact row-level pickers (catalog/pantry category reassignment).
interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  variant?: SelectVariant;
  className?: string;
}

const WRAPPER_STYLES: Record<SelectVariant, string> = {
  field: "relative block",
  inline: "relative inline-block shrink-0",
};

const SELECT_STYLES: Record<SelectVariant, string> = {
  field:
    "w-full appearance-none rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 pr-9 text-sm text-foreground transition-colors hover:border-border-strong focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50",
  inline:
    "appearance-none rounded-lg border border-border bg-transparent pl-1.5 pr-5 py-1 text-xs text-muted/70 transition-colors hover:text-foreground focus:outline-none focus:ring-2 focus:ring-accent/20",
};

const CHEVRON_STYLES: Record<SelectVariant, string> = {
  field: "right-3.5 h-4 w-4 text-muted",
  inline: "right-1.5 h-3 w-3 text-muted/70",
};

export function Select({ variant = "field", className = "", children, ...props }: SelectProps) {
  return (
    <div className={`${WRAPPER_STYLES[variant]} ${className}`}>
      <select {...props} className={SELECT_STYLES[variant]}>
        {children}
      </select>
      <div
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${CHEVRON_STYLES[variant]}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-full w-full">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
        </svg>
      </div>
    </div>
  );
}
