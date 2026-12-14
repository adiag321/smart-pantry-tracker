"use client";

import { useState } from "react";
import { Select } from "./Select";

const INPUT_CLASS =
  "w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20";
const LABEL_CLASS = "mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted";

interface AddProductModalProps {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
  categories: string[];
}

// Manual "add a new product + log it to inventory" path - the only other
// entry point for this (the "+ Add / Scan Product" link) goes to /scan,
// which requires a barcode or its own manual-entry flow. This gives Pantry
// and Catalog a quick inline alternative for items you don't want to go
// through the scan page for - POST /api/inventory already accepts every
// field here, so this is pure UI, no new backend route.
export function AddProductModal({ open, onClose, onAdded, categories }: AddProductModalProps) {
  const [name, setName] = useState("");
  const [store, setStore] = useState<"Walmart" | "HEB" | "Costco" | "Trader Joe's">("Walmart");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("item");
  const [price, setPrice] = useState("");
  const [aisle, setAisle] = useState("");
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  function reset() {
    setName("");
    setQuantity("1");
    setUnit("item");
    setPrice("");
    setAisle("");
    setCategory("");
    setError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedUnit = unit.trim();
    const parsedQuantity = Number(quantity);

    if (!trimmedName || !trimmedUnit || !parsedQuantity || parsedQuantity <= 0) {
      setError("Name, a positive quantity, and a unit are required.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          store,
          quantity: parsedQuantity,
          unit: trimmedUnit,
          category: category || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to add product");
        return;
      }

      // Price/aisle aren't accepted by /api/inventory (that route only
      // handles the purchase-log half); set them via the same PATCH the
      // Catalog page already uses for inline edits, if the user gave either.
      const productId = data.batch?.product_id as string | undefined;
      if (productId && (price || aisle)) {
        await fetch(`/api/products/${productId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(price ? { price: Number(price) } : {}),
            ...(aisle ? { aisle } : {}),
          }),
        });
      }

      reset();
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add product");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={() => {
          reset();
          onClose();
        }}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
      />
      <div className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-serif text-xl font-semibold text-foreground">Add Product</h2>
          <button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            title="Close"
            className="rounded-full p-1.5 text-muted hover:bg-surface-subtle hover:text-foreground"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="apm-name">Product Name</label>
            <input
              id="apm-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Great Value Whole Milk"
              className={INPUT_CLASS}
              autoFocus
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="apm-store">Store</label>
              <Select id="apm-store" value={store} onChange={(e) => setStore(e.target.value as "Walmart" | "HEB" | "Costco" | "Trader Joe's")}>
                <option value="Walmart">Walmart</option>
                <option value="HEB">HEB</option>
              </Select>
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="apm-category">Category</label>
              <Select id="apm-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="apm-quantity">Quantity</label>
              <input
                id="apm-quantity"
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className={INPUT_CLASS}
                required
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="apm-unit">Unit</label>
              <input
                id="apm-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="item, lb, g…"
                className={INPUT_CLASS}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="apm-price">Price (optional)</label>
              <input
                id="apm-price"
                type="number"
                min="0"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="2.99"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="apm-aisle">Aisle (optional)</label>
              <input
                id="apm-aisle"
                value={aisle}
                onChange={(e) => setAisle(e.target.value)}
                placeholder="A12"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="mt-1 flex w-full items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? "Adding…" : "Add to Inventory"}
          </button>
        </form>
      </div>
    </div>
  );
}
