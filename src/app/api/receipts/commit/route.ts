import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { toTitleCase } from "@/lib/format/titleCase";
import { isStoreName } from "@/lib/inventory/stores";
import { loadIngredientAliases, canonicalIngredientName } from "@/lib/inventory/ingredientAliases";
import { normalizeReceiptText } from "@/lib/receipts/matchReceiptItems";

type CommitItem = {
  rawName: string;
  productId: string | null;
  newProduct: { name: string; category: string | null } | null;
  quantity: number;
  unitPrice: number | null;
  updatePrice: boolean;
  updateStock: boolean;
};

type CommitResult = {
  rawName: string;
  productId: string | null;
  productName: string | null;
  created: boolean;
  priceUpdated: boolean;
  stockAdded: boolean;
  error: string | null;
};

// Applies the user-confirmed review table from the scan screen: resolves
// (or creates) each line's product, optionally updates its price and logs
// an inventory_batches purchase, and - regardless of those two toggles -
// always records the raw_text -> product mapping in receipt_item_aliases
// so the exact same OCR'd line from this store resolves instantly next
// time (see matchReceiptItems.ts). Each line is independent: one bad line
// doesn't roll back the rest, it just reports an error for that line.
export async function POST(request: NextRequest) {
  const body = await request.json();
  const store = body.store;
  const items = body.items as CommitItem[] | undefined;

  if (!isStoreName(store)) {
    return NextResponse.json({ error: "store must be a supported store" }, { status: 400 });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "items must be a non-empty array" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const aliases = await loadIngredientAliases(supabase);
  const results: CommitResult[] = [];

  for (const item of items) {
    try {
      let productId = item.productId;
      let productName: string | null = null;
      let created = false;

      if (!productId && item.newProduct?.name?.trim()) {
        const name = toTitleCase(item.newProduct.name.trim());
        const canonical = canonicalIngredientName(name, aliases);
        const { data: product, error } = await supabase
          .from("products")
          .upsert(
            {
              name,
              store,
              category: item.newProduct.category ?? null,
              canonical_ingredient: canonical,
              last_updated: new Date().toISOString(),
            },
            { onConflict: "name,store" },
          )
          .select()
          .single();
        if (error) throw new Error(error.message);
        productId = product.id;
        productName = product.name;
        created = true;
      }

      if (!productId) {
        results.push({
          rawName: item.rawName,
          productId: null,
          productName: null,
          created: false,
          priceUpdated: false,
          stockAdded: false,
          error: "No product selected or named for this line - skipped.",
        });
        continue;
      }

      if (!productName) {
        const { data: product, error } = await supabase
          .from("products")
          .select("name")
          .eq("id", productId)
          .single();
        if (error) throw new Error(error.message);
        productName = product.name;
      }

      let priceUpdated = false;
      if (item.updatePrice && item.unitPrice != null) {
        const { error: priceError } = await supabase
          .from("products")
          .update({ price: item.unitPrice, last_updated: new Date().toISOString() })
          .eq("id", productId);
        if (priceError) throw new Error(priceError.message);

        const { error: historyError } = await supabase
          .from("price_history")
          .insert({ product_id: productId, price: item.unitPrice });
        if (historyError) throw new Error(historyError.message);
        priceUpdated = true;
      }

      let stockAdded = false;
      if (item.updateStock && item.quantity > 0) {
        const { error: batchError } = await supabase.from("inventory_batches").insert({
          product_id: productId,
          quantity_remaining: item.quantity,
          unit: "ea",
          purchase_date: new Date().toISOString(),
        });
        if (batchError) throw new Error(batchError.message);
        stockAdded = true;
      }

      const { error: aliasError } = await supabase.from("receipt_item_aliases").upsert(
        {
          raw_text: normalizeReceiptText(item.rawName),
          store,
          product_id: productId,
        },
        { onConflict: "raw_text,store" },
      );
      if (aliasError) throw new Error(aliasError.message);

      results.push({
        rawName: item.rawName,
        productId,
        productName,
        created,
        priceUpdated,
        stockAdded,
        error: null,
      });
    } catch (err) {
      results.push({
        rawName: item.rawName,
        productId: item.productId,
        productName: null,
        created: false,
        priceUpdated: false,
        stockAdded: false,
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  return NextResponse.json({ results });
}
