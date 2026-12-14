"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

interface CategoryMovePopoverProps {
  categories: string[];
  current: string;
  onSelect: (category: string) => void;
  label: string;
}

type MenuPosition = { top: number; right: number; maxHeight: number };

const MENU_GAP = 4;
const VIEWPORT_MARGIN = 8;
const MAX_MENU_HEIGHT = 256;

// Bottom edge the menu must stay above: the viewport, or the top of the
// mobile dock when it is showing (it is fixed over the bottom of the page).
function usableBottom(): number {
  const dock = document.querySelector<HTMLElement>('nav[aria-label="Mobile Navigation"]');
  const dockTop = dock && dock.offsetParent !== null ? dock.getBoundingClientRect().top : window.innerHeight;
  return Math.min(window.innerHeight, dockTop) - VIEWPORT_MARGIN;
}

// Touch/keyboard-friendly fallback to drag-and-drop for recategorizing a
// single item: a tag-shaped icon button opens a popover listing every known
// category to tap, closing on selection or on an outside click. Deleting an
// item is a separate icon beside it, so this menu only ever moves things.
//
// The menu is position: fixed, placed from the trigger's rect, so a parent
// list's overflow-hidden (used for rounded corners) can't clip it, and it
// opens upward when there isn't room below (e.g. the last row on a page).
export function CategoryMovePopover({
  categories,
  current,
  onSelect,
  label,
}: CategoryMovePopoverProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [openUp, setOpenUp] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setPosition(null);
  }, []);

  // Place the menu before paint: below the trigger if it fits, otherwise
  // above it, whichever side has more room when neither fits fully.
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const trigger = triggerRef.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!trigger || !menu) return;
      const wanted = Math.min(menu.scrollHeight, MAX_MENU_HEIGHT);
      const below = usableBottom() - trigger.bottom - MENU_GAP;
      const above = trigger.top - MENU_GAP - VIEWPORT_MARGIN;
      const up = below < wanted && above > below;
      setOpenUp(up);
      setPosition({
        top: up ? trigger.top - MENU_GAP - Math.min(wanted, above) : trigger.bottom + MENU_GAP,
        right: Math.max(VIEWPORT_MARGIN, window.innerWidth - trigger.right),
        maxHeight: Math.max(120, Math.min(MAX_MENU_HEIGHT, up ? above : below)),
      });
    }
    place();
    // A fixed menu doesn't move with the page, so keep it pinned to its row
    // while scrolling, and close it once that row scrolls off screen.
    // Scrolling inside the menu itself (a long category list) is ignored.
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      const trigger = triggerRef.current?.getBoundingClientRect();
      if (!trigger || trigger.bottom < 0 || trigger.top > window.innerHeight) close();
      else place();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent | TouchEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        close();
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
    };
  }, [open, close]);

  // Escape closes and returns focus to the trigger; arrow keys move focus
  // between menu items. preventScroll stops focusing an item from scrolling
  // the page (which would also trigger the close-on-scroll above).
  useEffect(() => {
    if (!open || !position) return;
    const menu = menuRef.current;
    const items = () => Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        triggerRef.current?.focus({ preventScroll: true });
        return;
      }
      const all = items();
      if (all.length === 0) return;
      const currentIndex = all.indexOf(document.activeElement as HTMLButtonElement);

      if (e.key === "ArrowDown") {
        e.preventDefault();
        all[(currentIndex + 1 + all.length) % all.length]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        all[(currentIndex - 1 + all.length) % all.length]?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    const all = items();
    const start = all.find((item) => item.dataset.current === "true") ?? all[0];
    start?.focus({ preventScroll: true });
    // Scroll only the menu (not the page) so the current category is visible.
    if (menu && start) {
      menu.scrollTop = Math.max(0, start.offsetTop - (menu.clientHeight - start.offsetHeight) / 2);
    }
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, position, close]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Move to category"
        className="flex h-10 w-10 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-subtle hover:text-foreground sm:h-9 sm:w-9"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
        >
          <path d="M20.59 13.41 11 3.83A2 2 0 0 0 9.59 3.2L4 3a1 1 0 0 0-1 1l.2 5.59a2 2 0 0 0 .59 1.4l9.58 9.59a2 2 0 0 0 2.83 0l4.4-4.4a2 2 0 0 0 0-2.77Z" />
          <circle cx="7.5" cy="7.5" r="1.25" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          data-placement={openUp ? "top" : "bottom"}
          style={
            position
              ? { top: position.top, right: position.right, maxHeight: position.maxHeight }
              : { visibility: "hidden", top: 0, right: 0 }
          }
          className="fixed z-40 w-56 overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1 shadow-lg"
        >
          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">
            Move to
          </div>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="menuitem"
              data-current={cat === current}
              onClick={() => {
                onSelect(cat);
                close();
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-surface-subtle focus:bg-surface-subtle focus:outline-none sm:py-1.5 sm:text-xs ${
                cat === current ? "font-semibold text-accent" : "text-foreground"
              }`}
            >
              <span className="truncate">{cat}</span>
              {cat === current && <span>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
