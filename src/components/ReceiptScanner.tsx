"use client";

import { useRef, useState } from "react";
import { PRODUCT_CATEGORIES, suggestCategory } from "@/lib/inventory/productCategories";
import { Select } from "@/components/Select";
import { STORES, type StoreName } from "@/lib/inventory/stores";

type ReceiptLineMatch = {
  rawName: string;
  quantity: number;
  unit: string | null;
  unitPrice: number | null;
  totalPrice: number | null;
  isGrocery: boolean;
  status: "learned" | "matched" | "ambiguous" | "unmatched";
  productId: string | null;
  productName: string | null;
  currentPrice: number | null;
  currentCategory: string | null;
  candidates: { id: string; name: string; price: number | null; category: string | null }[];
  suggestedName: string;
  isWeightNormalized: boolean;
  originalQuantity: number;
  originalUnit: string | null;
};

type StoreProduct = { id: string; name: string; price: number | null; category: string | null };

// A row's selected product is either an existing product id, or "new" -
// held separately from the server's initial guess so editing never has to
// mutate the original match data.
type ReviewRow = Omit<ReceiptLineMatch, "unitPrice"> & {
  selection: string; // product id, or the literal string "new"
  newName: string;
  newCategory: string;
  quantity: number;
  unitPrice: string;
  updatePrice: boolean;
  updateStock: boolean;
  // Independent from isGrocery (the server's grocery-vs-not guess) - this is
  // the user-facing, user-overridable "don't save this line" toggle. Starts
  // excluded for non-grocery lines, but either kind of line can be flipped.
  excluded: boolean;
};

type ReceiptFilter = "ALL" | "LEARNED" | "NEW" | "EXCLUDED";

const STATUS_LABEL: Record<ReceiptLineMatch["status"], string> = {
  learned: "✓ learned",
  matched: "✓ confident",
  ambiguous: "~ ambiguous",
  unmatched: "✗ no match",
};

const STATUS_STYLE: Record<ReceiptLineMatch["status"], string> = {
  learned: "bg-accent-soft text-accent",
  matched: "bg-accent-soft text-accent",
  ambiguous: "bg-warning-soft text-warning",
  unmatched: "bg-danger-soft text-danger",
};

function toRow(match: ReceiptLineMatch): ReviewRow {
  const isNew = !match.productId;
  return {
    ...match,
    selection: isNew ? "new" : match.productId!,
    newName: match.suggestedName,
    newCategory: suggestCategory(match.suggestedName),
    quantity: match.quantity,
    unitPrice: match.unitPrice != null ? String(match.unitPrice) : "",
    updatePrice: match.unitPrice != null,
    // Non-grocery lines default to not touching stock (they're not pantry
    // items), but price can still be tracked for them like anything else -
    // both checkboxes stay fully editable either way.
    updateStock: match.isGrocery,
    excluded: !match.isGrocery,
  };
}

export function ReceiptScanner({ customCategories }: { customCategories: string[] }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [store, setStore] = useState<StoreName>("Walmart");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [storeProducts, setStoreProducts] = useState<StoreProduct[]>([]);
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [showPhotoPreview, setShowPhotoPreview] = useState(false);
  const [receiptFilter, setReceiptFilter] = useState<ReceiptFilter>("ALL");

  const categoryOptions = [
    ...PRODUCT_CATEGORIES,
    ...customCategories.filter((c) => !(PRODUCT_CATEGORIES as readonly string[]).includes(c)),
  ];

  async function loadStoreProducts(forStore: StoreName) {
    try {
      const res = await fetch("/api/products");
      const data = await res.json();
      const products = (data.products ?? []) as {
        id: string;
        name: string;
        store: string;
        price: number | null;
        category: string | null;
      }[];
      setStoreProducts(
        products
          .filter((p) => p.store === forStore)
          .map((p) => ({ id: p.id, name: p.name, price: p.price, category: p.category })),
      );
    } catch {
      setStoreProducts([]);
    }
  }

  // The category of whichever product a row currently resolves to - looked
  // up live rather than frozen at scan time, since switching the "Matched
  // to" dropdown to a different candidate or catalog product should show
  // that product's own category, not the one the server guessed first.
  function selectedCategory(row: ReviewRow): string | null {
    if (row.selection === "new") return null;
    if (row.selection === row.productId) return row.currentCategory;
    const candidate = row.candidates.find((c) => c.id === row.selection);
    if (candidate) return candidate.category;
    return storeProducts.find((p) => p.id === row.selection)?.category ?? null;
  }

  // Same lookup as selectedCategory, for the product's name - used to fill
  // the read-only "Name of product" box when an existing product is
  // selected, mirroring the editable name box shown for "+ New product".
  function selectedProductName(row: ReviewRow): string | null {
    if (row.selection === "new") return null;
    if (row.selection === row.productId) return row.productName;
    const candidate = row.candidates.find((c) => c.id === row.selection);
    if (candidate) return candidate.name;
    return storeProducts.find((p) => p.id === row.selection)?.name ?? null;
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setScanError("");
    setSummary(null);
    setScanning(true);
    setReceiptFilter("ALL");

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      const [, base64] = dataUrl.split(",", 2);
      setUploadedPhotoUrl(dataUrl);
      try {
        await loadStoreProducts(store);
        const res = await fetch("/api/receipts/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageBase64: base64, mimeType: file.type || "image/jpeg", store }),
        });
        const data = await res.json();
        if (!res.ok) {
          setScanError(data.error ?? "Failed to read receipt.");
          setRows(null);
          return;
        }
        setRows((data.items as ReceiptLineMatch[]).map(toRow));
        setShowPhotoPreview(true);
      } catch {
        setScanError("Network error while reading receipt.");
      } finally {
        setScanning(false);
      }
    };
    reader.onerror = () => {
      setScanError("Could not read that image file.");
      setScanning(false);
    };
    reader.readAsDataURL(file);
  }

  function updateRow(index: number, patch: Partial<ReviewRow>) {
    setRows((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  }

  function toggleItemExclusion(index: number) {
    setRows((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      const row = next[index];
      const nowExcluded = !row.excluded;
      next[index] = {
        ...row,
        excluded: nowExcluded,
        updatePrice: nowExcluded ? false : !!row.unitPrice,
        updateStock: !nowExcluded,
      };
      return next;
    });
  }

  function toggleBulkFlag(flag: "updatePrice" | "updateStock") {
    setRows((prev) => {
      if (!prev) return prev;
      const activeRows = prev.filter((r) => !r.excluded);
      if (activeRows.length === 0) return prev;
      const nextVal = !activeRows.every((r) => r[flag]);
      return prev.map((r) => (r.excluded ? r : { ...r, [flag]: nextVal }));
    });
  }

  async function handleSaveAll() {
    if (!rows) return;
    setSaving(true);
    setSummary(null);
    try {
      // Excluded lines (non-grocery by default - paper towels, bags, fees,
      // etc. - or anything the user manually excluded) are never written to
      // the Products/Inventory catalog, but a user can "Restore" any line
      // (grocery or not) to include it anyway.
      const includedRows = rows.filter((row) => !row.excluded);
      const skipped = rows.length - includedRows.length;
      const payload = includedRows.map((row) => ({
        rawName: row.rawName,
        productId: row.selection !== "new" ? row.selection : null,
        newProduct:
          row.selection === "new" ? { name: row.newName, category: row.newCategory || null } : null,
        quantity: row.quantity,
        unitPrice: row.unitPrice ? parseFloat(row.unitPrice) : null,
        updatePrice: row.updatePrice,
        updateStock: row.updateStock,
      }));

      if (payload.length === 0) {
        setSummary(`No items to save (${skipped} line(s) excluded).`);
        setRows(null);
        return;
      }

      const res = await fetch("/api/receipts/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store, items: payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        setScanError(data.error ?? "Failed to save receipt.");
        return;
      }

      const results = data.results as { error: string | null; created: boolean; priceUpdated: boolean; stockAdded: boolean }[];
      const created = results.filter((r) => r.created).length;
      const priceUpdated = results.filter((r) => r.priceUpdated).length;
      const stockAdded = results.filter((r) => r.stockAdded).length;
      const failed = results.filter((r) => r.error).length;

      if (stockAdded > 0 || priceUpdated > 0) {
        window.dispatchEvent(new CustomEvent("inventory-updated"));
        localStorage.setItem("inventory-updated", String(Date.now()));
      }

      setSummary(
        `Saved ${results.length - failed} item(s): ${created} new product(s) created, ` +
          `${priceUpdated} price(s) updated, ${stockAdded} added to inventory.` +
          (failed ? ` ${failed} line(s) failed - see below.` : "") +
          (skipped ? ` ${skipped} line(s) excluded.` : ""),
      );
      setRows(null);
    } catch {
      setScanError("Network error while saving receipt.");
    } finally {
      setSaving(false);
    }
  }

  const learnedCount = rows?.filter((r) => !r.excluded && r.selection !== "new").length ?? 0;
  const newCount = rows?.filter((r) => !r.excluded && r.selection === "new").length ?? 0;
  const excludedCount = rows?.filter((r) => r.excluded).length ?? 0;
  const filteredRows = (rows ?? [])
    .map((row, i) => ({ row, i }))
    .filter(({ row }) => {
      if (receiptFilter === "LEARNED") return !row.excluded && row.selection !== "new";
      if (receiptFilter === "NEW") return !row.excluded && row.selection === "new";
      if (receiptFilter === "EXCLUDED") return row.excluded;
      return true;
    });

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold text-foreground">Scan a Receipt</h2>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="receipt-store" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
              Store
            </label>
            <Select
              id="receipt-store"
              value={store}
              onChange={(e) => setStore(e.target.value as StoreName)}
              disabled={scanning || !!rows}
            >
              {STORES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={scanning}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground shadow-xs transition-all hover:bg-accent-hover disabled:opacity-50"
            >
              {scanning ? "Reading receipt…" : "Take Photo / Upload Receipt"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </div>
        <p className="mt-2.5 text-xs text-muted">
          Pick the store the receipt is from first - matching and new items are scoped to that
          store&apos;s catalog.
        </p>

        {uploadedPhotoUrl && (
          <div className="mt-3 border-t border-border pt-3">
            <button
              type="button"
              onClick={() => setShowPhotoPreview((v) => !v)}
              aria-expanded={showPhotoPreview}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-semibold text-foreground transition-colors hover:border-border-strong"
            >
              {showPhotoPreview ? "Hide Receipt Image" : "View Receipt Image"}
            </button>
            {showPhotoPreview && (
              <div className="mt-3 overflow-hidden rounded-xl border border-border bg-black/5">
                {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded data: URL, not a static asset next/image can optimize */}
                <img
                  src={uploadedPhotoUrl}
                  alt="Uploaded receipt preview"
                  className="max-h-96 w-full object-contain"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {scanError && (
        <div className="rounded-xl bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">{scanError}</div>
      )}
      {summary && (
        <div className="rounded-xl bg-accent-soft px-4 py-2.5 text-sm font-medium text-accent">{summary}</div>
      )}

      {rows && rows.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          <div className="flex flex-col gap-3 border-b border-border bg-surface-subtle/50 px-5 py-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="mr-1 text-sm font-semibold text-foreground">
                Review {rows.length} item{rows.length === 1 ? "" : "s"}
              </h3>
              <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-border bg-surface-subtle p-1">
                {([
                  ["ALL", `All (${rows.length})`],
                  ["LEARNED", `Learned (${learnedCount})`],
                  ["NEW", `New (${newCount})`],
                  ["EXCLUDED", `Excluded (${excludedCount})`],
                ] as [ReceiptFilter, string][]).map(([f, label]) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setReceiptFilter(f)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-all ${
                      receiptFilter === f ? "bg-card text-foreground shadow-xs" : "text-muted hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => toggleBulkFlag("updatePrice")}
                className="rounded-full border border-border bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-border-strong"
              >
                Update all prices
              </button>
              <button
                type="button"
                onClick={() => toggleBulkFlag("updateStock")}
                className="rounded-full border border-border bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-border-strong"
              >
                Add all to stock
              </button>
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={saving}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground shadow-xs transition-colors hover:bg-accent-hover disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save All"}
              </button>
            </div>
          </div>

          <div className="divide-y divide-border">
            {filteredRows.map(({ row, i }) => (
              <div key={i} className="flex flex-col gap-2.5 px-5 py-4 sm:flex-row sm:items-start sm:gap-4">
                <div className="min-w-0 sm:w-40">
                  <p
                    className={`truncate text-sm font-medium ${row.excluded ? "text-muted line-through" : "text-foreground"}`}
                    title={row.rawName}
                  >
                    &quot;{row.rawName}&quot;
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[row.status]}`}>
                      {STATUS_LABEL[row.status]}
                    </span>
                    {!row.isGrocery && (
                      <span className="inline-block rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold text-muted">
                        non-grocery
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleItemExclusion(i)}
                    title={row.excluded ? "Restore item to receipt import" : "Exclude from save"}
                    className={`mt-1.5 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-semibold transition-colors hover:bg-surface-subtle ${
                      row.excluded ? "text-accent" : "text-muted"
                    }`}
                  >
                    {row.excluded ? "↺ Restore" : "✕ Exclude"}
                  </button>
                </div>

                <div className={`min-w-0 flex-1 ${row.excluded ? "opacity-50" : ""}`}>
                  {row.selection === "new" ? (
                    <>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                        Matched to
                      </label>
                      <Select
                        value={row.selection}
                        onChange={(e) => updateRow(i, { selection: e.target.value })}
                        disabled={row.excluded}
                      >
                        <option value="new">+ New product…</option>
                        {row.candidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} (candidate)
                          </option>
                        ))}
                        {row.productId && !row.candidates.some((c) => c.id === row.productId) && (
                          <option value={row.productId}>{row.productName}</option>
                        )}
                        {storeProducts
                          .filter((p) => p.id !== row.productId && !row.candidates.some((c) => c.id === p.id))
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </Select>

                      <div className="my-2 flex items-center gap-2">
                        <div className="h-px flex-1 bg-border" />
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">or</span>
                        <div className="h-px flex-1 bg-border" />
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          value={row.newName}
                          onChange={(e) => updateRow(i, { newName: e.target.value })}
                          placeholder="Product name"
                          disabled={row.excluded}
                          className="w-full rounded-xl border border-border bg-surface-subtle/60 px-3 py-1.5 text-sm text-foreground focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                        />
                        <Select
                          value={row.newCategory}
                          onChange={(e) => updateRow(i, { newCategory: e.target.value })}
                          disabled={row.excluded}
                        >
                          <option value="">Uncategorized</option>
                          {categoryOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                          Matched to
                        </label>
                        <Select
                          value={row.selection}
                          onChange={(e) => updateRow(i, { selection: e.target.value })}
                          disabled={row.excluded}
                        >
                          <option value="new">+ New product…</option>
                          {row.candidates.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} (candidate)
                            </option>
                          ))}
                          {row.productId && !row.candidates.some((c) => c.id === row.productId) && (
                            <option value={row.productId}>{row.productName}</option>
                          )}
                          {storeProducts
                            .filter((p) => p.id !== row.productId && !row.candidates.some((c) => c.id === p.id))
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </Select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">
                          Category
                        </label>
                        <button
                          type="button"
                          disabled={row.excluded}
                          title="Click to edit product name or category"
                          onClick={() =>
                            updateRow(i, {
                              selection: "new",
                              newName: selectedProductName(row) ?? row.suggestedName,
                              newCategory: selectedCategory(row) ?? row.newCategory,
                            })
                          }
                          className="w-full truncate rounded-xl border border-border bg-surface-subtle/60 px-3 py-1.5 text-left text-sm font-medium text-foreground transition-colors hover:border-accent/50 disabled:cursor-not-allowed"
                        >
                          {selectedCategory(row) ?? "Uncategorized"}
                        </button>
                      </div>
                    </div>
                  )}

                  {row.isWeightNormalized && (
                    <p className="mt-1.5 text-xs text-muted">
                      Receipt: {row.originalQuantity} {row.originalUnit} — priced per 1 {row.originalUnit}
                    </p>
                  )}
                </div>

                <div className={`flex shrink-0 items-start gap-2.5 sm:w-56 ${row.excluded ? "opacity-50" : ""}`}>
                  <div className="w-20">
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">Qty</label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={row.quantity}
                        onChange={(e) => updateRow(i, { quantity: parseFloat(e.target.value) || 0 })}
                        disabled={row.excluded}
                        className={`w-full rounded-xl border border-border bg-surface-subtle/60 px-2.5 py-1.5 text-sm text-foreground focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20 ${
                          row.unit ? "pr-7" : ""
                        }`}
                      />
                      {row.unit && (
                        <span
                          className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs font-semibold ${
                            row.unit.toLowerCase() === "lb" ? "text-accent" : "text-muted"
                          }`}
                        >
                          {row.unit}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex-1">
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">Price</label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-accent">
                        $
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.unitPrice}
                        onChange={(e) => updateRow(i, { unitPrice: e.target.value })}
                        placeholder="0.00"
                        disabled={row.excluded}
                        className="w-full rounded-xl border border-border bg-surface-subtle/60 py-1.5 pl-6 pr-2.5 font-mono text-sm text-foreground focus:border-accent focus:bg-card focus:outline-none focus:ring-2 focus:ring-accent/20"
                      />
                    </div>
                  </div>
                </div>

                <div className={`flex shrink-0 flex-col gap-1.5 text-xs text-foreground sm:w-28 ${row.excluded ? "opacity-50" : ""}`}>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={row.updatePrice}
                      onChange={(e) => updateRow(i, { updatePrice: e.target.checked })}
                      disabled={row.excluded}
                      className="h-3.5 w-3.5 rounded border-border text-accent focus:ring-2 focus:ring-accent/20"
                    />
                    Update price
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={row.updateStock}
                      onChange={(e) => updateRow(i, { updateStock: e.target.checked })}
                      disabled={row.excluded}
                      className="h-3.5 w-3.5 rounded border-border text-accent focus:ring-2 focus:ring-accent/20"
                    />
                    Add to stock
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
