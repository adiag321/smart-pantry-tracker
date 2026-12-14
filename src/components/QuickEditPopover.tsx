"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface QuickEditPopoverProps {
  label: string;
  title: string;
  popoverTitle: string;
  value: string;
  displayValue: string | null;
  unsetLabel: string;
  inputType: "text" | "number";
  placeholder: string;
  suggestions?: string[];
  onSave: (value: string) => void;
}

const FORM_WIDTH = 224; // w-56

// Click-to-edit chip for a single product field (aisle or price) - same
// click-to-open/outside-click-to-close/portal-positioned pattern as
// CategoryMovePopover, since this also lives inside a category card with
// overflow-hidden. Unlike that one, the trigger itself displays the
// current value (or an unset affordance) rather than a fixed icon, so the
// chip doubles as both label and button.
export function QuickEditPopover({
  label,
  title,
  popoverTitle,
  value,
  displayValue,
  unsetLabel,
  inputType,
  placeholder,
  suggestions,
  onSave,
}: QuickEditPopoverProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [draft, setDraft] = useState(value);
  const containerRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function updatePosition() {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition({ top: rect.bottom + 4, left: Math.max(8, rect.left) });
    }
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      const insideTrigger = containerRef.current?.contains(target);
      const insideForm = formRef.current?.contains(target);
      if (!insideTrigger && !insideForm) setOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    onSave(draft.trim());
    setOpen(false);
  }

  return (
    <div ref={containerRef} className="inline-block shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setDraft(value);
          setOpen((v) => !v);
        }}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={title}
        className={
          displayValue
            ? "inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-accent/50"
            : "inline-flex items-center gap-1 rounded-lg border border-dashed border-border-strong px-2 py-0.5 text-xs font-medium text-muted transition-colors hover:border-accent hover:text-accent"
        }
      >
        {displayValue ?? unsetLabel}
      </button>

      {open &&
        position &&
        createPortal(
          <form
            ref={formRef}
            onSubmit={handleSave}
            style={{ top: position.top, left: position.left, width: FORM_WIDTH }}
            className="fixed z-50 rounded-xl border border-border bg-card p-3 shadow-lg"
          >
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{popoverTitle}</p>
            <input
              type={inputType}
              step={inputType === "number" ? "0.01" : undefined}
              min={inputType === "number" ? "0" : undefined}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={placeholder}
              autoFocus
              className="w-full rounded-lg border border-border bg-surface-subtle/60 px-2.5 py-1.5 text-sm text-foreground focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
            {suggestions && suggestions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setDraft(s)}
                    className="rounded-md border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted hover:border-accent hover:text-accent"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            <div className="mt-2.5 flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onSave("");
                  setOpen(false);
                }}
                className="text-xs font-medium text-muted hover:text-danger"
              >
                Clear
              </button>
              <span className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-muted hover:bg-surface-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground hover:bg-accent-hover"
                >
                  Save
                </button>
              </span>
            </div>
          </form>,
          document.body,
        )}
    </div>
  );
}
