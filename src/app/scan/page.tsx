"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PRODUCT_CATEGORIES, suggestCategory } from "@/lib/inventory/productCategories";
import { toTitleCase } from "@/lib/format/titleCase";
import { Select } from "@/components/Select";
import { STORES, type StoreName } from "@/lib/inventory/stores";
import { ReceiptScanner } from "@/components/ReceiptScanner";

// These stores aren't organized into pantry aisles the way Walmart/HEB are,
// so there's nothing meaningful to put in the aisle field.
const AISLELESS_STORES: readonly StoreName[] = ["Costco", "Trader Joe's"];

type LookupResult = {
  upc: string;
  source: "products" | "openfoodfacts" | "none";
  name?: string;
  product?: {
    name: string;
    store: StoreName;
    id: string;
    category?: string | null;
    aisle?: string | null;
    price?: number | null;
  };
};

export default function ProductsPage() {
  const [mode, setMode] = useState<"barcode" | "receipt">("barcode");
  const videoRef = useRef<HTMLVideoElement>(null);
  const [scanning, setScanning] = useState(false);
  const [upc, setUpc] = useState("");
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [store, setStore] = useState<"Walmart" | "HEB" | "Costco" | "Trader Joe's">("Walmart");
  const [category, setCategory] = useState("");
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [aisle, setAisle] = useState("");
  const [price, setPrice] = useState("");
  const [addToInventory, setAddToInventory] = useState(false);

  useEffect(() => {
    fetch("/api/categories")
      .then((res) => res.json())
      .then((data) => setCustomCategories(data.categories ?? []))
      .catch(() => {
        // fall back to the predefined category list only
      });
  }, []);

  const categoryOptions = [
    ...PRODUCT_CATEGORIES,
    ...customCategories.filter((c) => !(PRODUCT_CATEGORIES as readonly string[]).includes(c)),
  ];

  useEffect(() => {
    if (!scanning || !videoRef.current) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let detectInterval: ReturnType<typeof setInterval> | null = null;
    let zxingControls: { stop: () => void } | null = null;

    async function start() {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      if (stopped || !videoRef.current) return;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      if ("BarcodeDetector" in window) {
        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector: new (opts: { formats: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
            };
          }
        ).BarcodeDetector;
        const detector = new BarcodeDetectorCtor({ formats: ["ean_13", "upc_a", "upc_e"] });
        detectInterval = setInterval(async () => {
          if (!videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]) handleDetected(codes[0].rawValue);
          } catch {
            // transient decode failure on mid-motion frame
          }
        }, 500);
      } else {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader();
        zxingControls = await reader.decodeFromVideoElement(videoRef.current, (result) => {
          if (result) handleDetected(result.getText());
        });
      }
    }

    start().catch((err) => setError((err as Error).message));

    return () => {
      stopped = true;
      if (detectInterval) clearInterval(detectInterval);
      zxingControls?.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleDetected is stable enough for this effect's lifetime
  }, [scanning]);

  async function handleDetected(code: string) {
    setScanning(false);
    setUpc(code);
    await runLookup(code);
  }

  async function runLookup(code: string) {
    setError("");
    setSaved(false);
    setLookupLoading(true);
    try {
      const res = await fetch(`/api/barcode/${encodeURIComponent(code)}`);
      const data = await res.json();
      setLookup(data);

      if (res.ok && data.source === "products") {
        const formatted = toTitleCase(data.product.name);
        setName(formatted);
        setStore(data.product.store);
        if (data.product.category) setCategory(data.product.category);
        else setCategory(suggestCategory(formatted));
        // Pre-fill the existing aisle/price so re-saving (e.g. to log a
        // restock) doesn't blank them out - the save always overwrites
        // these fields with whatever the form currently holds.
        setAisle(AISLELESS_STORES.includes(data.product.store) ? "" : (data.product.aisle ?? ""));
        setPrice(data.product.price != null ? String(data.product.price) : "");
      } else if (res.ok && data.source === "openfoodfacts") {
        const formatted = toTitleCase(data.name);
        setName(formatted);
        setCategory(suggestCategory(formatted));
      } else {
        setError("Barcode not found in database — enter the product details manually.");
      }
    } catch {
      setError("Failed to look up barcode.");
    } finally {
      setLookupLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaved(false);
    setSaving(true);

    const formattedName = toTitleCase(name);

    try {
      const res = await fetch("/api/products/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formattedName,
          store,
          aisle: aisle || null,
          price: price ? parseFloat(price) : null,
          category: category || null,
          barcode: upc || undefined,
          quantity: addToInventory ? 1 : undefined,
          unit: addToInventory ? "ea" : undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to save");
        return;
      }

      if (addToInventory) {
        window.dispatchEvent(new CustomEvent("inventory-updated"));
        localStorage.setItem("inventory-updated", String(Date.now()));
      }

      setSaved(true);
      setName("");
      setCategory("");
      setAisle("");
      setPrice("");
      setAddToInventory(false);
      setUpc("");
      setLookup(null);
    } catch {
      setError("Network error while saving.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Scan &amp; Add Products</h1>
          <p className="mt-1 text-sm text-muted">
            Scan a barcode or enter details manually to save to your catalog and inventory.
          </p>
        </div>
        <Link
          href="/catalog"
          className="inline-flex self-start text-sm font-semibold text-accent hover:underline sm:self-auto"
        >
          View All Products →
        </Link>
      </div>

      <div className="mb-5 flex gap-2 rounded-xl border border-border bg-surface-subtle/50 p-1">
        <button
          type="button"
          onClick={() => setMode("barcode")}
          className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            mode === "barcode" ? "bg-card text-foreground shadow-xs" : "text-muted hover:text-foreground"
          }`}
        >
          Barcode Scanner
        </button>
        <button
          type="button"
          onClick={() => setMode("receipt")}
          className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            mode === "receipt" ? "bg-card text-foreground shadow-xs" : "text-muted hover:text-foreground"
          }`}
        >
          Scan Receipt
        </button>
      </div>

      {mode === "receipt" && <ReceiptScanner customCategories={customCategories} />}

      {mode === "barcode" && (
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Camera Scanner & UPC Lookup */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <h2 className="mb-3 text-base font-semibold text-foreground">Barcode Scanner</h2>

            {!scanning ? (
              <button
                type="button"
                onClick={() => setScanning(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4.5 w-4.5">
                  <path d="M4 7V5a1 1 0 0 1 1-1h2M4 17v2a1 1 0 0 0 1 1h2M20 7V5a1 1 0 0 0-1-1h-2M20 17v2a1 1 0 0 1-1 1h-2" />
                  <path d="M7 9v6M10.5 9v6M14 9v6M17 9v6" />
                </svg>
                Start Camera Scan
              </button>
            ) : (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-xl border-2 border-accent bg-black">
                  <video ref={videoRef} className="w-full" muted playsInline />
                </div>
                <button
                  type="button"
                  onClick={() => setScanning(false)}
                  className="w-full rounded-xl border border-border bg-surface-subtle px-4 py-2 text-sm font-semibold text-foreground hover:bg-border/40"
                >
                  Stop Camera
                </button>
              </div>
            )}

            <div className="mt-4 border-t border-border pt-4">
              <label htmlFor="manual-upc" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
                Manual UPC Lookup
              </label>
              <div className="flex gap-2">
                <input
                  id="manual-upc"
                  value={upc}
                  onChange={(e) => setUpc(e.target.value)}
                  placeholder="Enter barcode number…"
                  className="min-w-0 flex-1 rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                />
                <button
                  type="button"
                  onClick={() => upc && runLookup(upc)}
                  disabled={!upc || lookupLoading}
                  className="shrink-0 rounded-xl border border-border bg-surface-subtle px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-border-strong disabled:opacity-50"
                >
                  {lookupLoading ? "…" : "Look up"}
                </button>
              </div>
              {lookup && lookup.source !== "none" && (
                <p className="mt-2.5 rounded-lg bg-accent-soft px-3 py-1.5 text-xs font-medium text-accent">
                  {lookup.source === "products"
                    ? "Matched existing product in your catalog."
                    : "Identified via Open Food Facts database."}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Right: Product & Stock Form */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-7"
        >
          <h2 className="text-base font-semibold text-foreground">Product Details</h2>

          <div className="space-y-3.5">
            <div>
              <label htmlFor="product-name" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                Product Name *
              </label>
              <input
                id="product-name"
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (!category && val.trim().length > 2) {
                    setCategory(suggestCategory(val));
                  }
                }}
                placeholder="e.g. Amul Paneer, Basmati Rice, Barilla Penne"
                className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="product-category" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Category
                </label>
                <Select
                  id="product-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {categoryOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="product-store" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Store
                </label>
                <Select
                  id="product-store"
                  value={store}
                  onChange={(e) => {
                    const next = e.target.value as StoreName;
                    setStore(next);
                    if (AISLELESS_STORES.includes(next)) setAisle("");
                  }}
                  disabled={lookup?.source === "products"}
                >
                  {STORES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="product-aisle" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Aisle (Optional)
                </label>
                <input
                  id="product-aisle"
                  value={AISLELESS_STORES.includes(store) ? "" : aisle}
                  onChange={(e) => setAisle(e.target.value)}
                  disabled={AISLELESS_STORES.includes(store)}
                  placeholder={AISLELESS_STORES.includes(store) ? "Not applicable" : "e.g. Dairy - A12"}
                  className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>
              <div>
                <label htmlFor="product-price" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Price ($)
                </label>
                <input
                  id="product-price"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0.00"
                  type="number"
                  step="0.01"
                  min="0"
                  className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 font-mono text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                />
              </div>
            </div>
          </div>

          {/* Stocking Section */}
          <label
            htmlFor="add-to-inventory"
            className="mt-1 flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-surface-subtle/50 p-4"
          >
            <input
              id="add-to-inventory"
              type="checkbox"
              checked={addToInventory}
              onChange={(e) => setAddToInventory(e.target.checked)}
              className="h-4 w-4 rounded border-border text-accent focus:ring-2 focus:ring-accent/20"
            />
            <span className="text-sm font-medium text-foreground">
              Add this product to inventory
              <span className="ml-1.5 font-normal text-muted">
                (logs 1 ea in stock — adjust the quantity later from Pantry)
              </span>
            </span>
          </label>

          {error && (
            <div className="rounded-xl bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
              {error}
            </div>
          )}
          {saved && (
            <div className="rounded-xl bg-accent-soft px-4 py-2.5 text-sm font-medium text-accent">
              Product saved successfully!
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="mt-1 w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save Product"}
          </button>
        </form>
      </div>
      )}
    </main>
  );
}
