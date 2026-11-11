"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PRODUCT_CATEGORIES, suggestCategory } from "@/lib/inventory/productCategories";
import { toTitleCase } from "@/lib/format/titleCase";

type LookupResult = {
  upc: string;
  source: "products" | "openfoodfacts" | "none";
  name?: string;
  product?: { name: string; store: "Walmart" | "HEB"; id: string; category?: string | null };
};

export default function ProductsPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [scanning, setScanning] = useState(false);
  const [upc, setUpc] = useState("");
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [store, setStore] = useState<"Walmart" | "HEB">("Walmart");
  const [category, setCategory] = useState("");
  const [aisle, setAisle] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [expiryDate, setExpiryDate] = useState("");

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
          quantity: quantity ? parseFloat(quantity) : undefined,
          unit: unit || undefined,
          expiryDate: expiryDate || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to save");
        return;
      }

      setSaved(true);
      setName("");
      setCategory("");
      setAisle("");
      setPrice("");
      setQuantity("");
      setUnit("");
      setExpiryDate("");
      setUpc("");
      setLookup(null);
    } catch {
      setError("Network error while saving.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-24 sm:px-6 sm:pt-8 md:pb-12">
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
          View Products Catalog →
        </Link>
      </div>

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
                <select
                  id="product-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                >
                  <option value="">Uncategorized</option>
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="product-store" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Store
                </label>
                <select
                  id="product-store"
                  value={store}
                  onChange={(e) => setStore(e.target.value as "Walmart" | "HEB")}
                  disabled={lookup?.source === "products"}
                  className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
                >
                  <option value="Walmart">Walmart</option>
                  <option value="HEB">HEB</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="product-aisle" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                  Aisle (Optional)
                </label>
                <input
                  id="product-aisle"
                  value={aisle}
                  onChange={(e) => setAisle(e.target.value)}
                  placeholder="e.g. Dairy - A12"
                  className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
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
          <div className="mt-1 rounded-xl border border-border bg-surface-subtle/50 p-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
              Log Purchase to Inventory (Optional)
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="stock-qty" className="mb-1 block text-[11px] font-medium text-muted">
                  Quantity
                </label>
                <input
                  id="stock-qty"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  type="number"
                  step="any"
                  min="0"
                  placeholder="1"
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label htmlFor="stock-unit" className="mb-1 block text-[11px] font-medium text-muted">
                  Unit
                </label>
                <input
                  id="stock-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="ea, g, cup"
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label htmlFor="stock-expiry" className="mb-1 block text-[11px] font-medium text-muted">
                  Expiry Date
                </label>
                <input
                  id="stock-expiry"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  type="date"
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>
          </div>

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
    </main>
  );
}
