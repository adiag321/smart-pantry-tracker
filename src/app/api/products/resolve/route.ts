import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { findMatchingProduct, moreSpecificName } from "@/lib/inventory/findMatchingProduct";
import { toTitleCase } from "@/lib/format/titleCase";

// Combined product save (PRD section 3A/3F/3L): upserts `products` (same
// upsert-by-(name,store) + price_history append as the old /api/products
// POST) and, when a quantity/unit are given, also logs a purchase straight
// into inventory_batches in the same request (same write path as the old
// /api/inventory POST) - so catalog entry and "I just bought this" don't
// have to be two separate screens. Quantity/unit are optional: updating a
// price without having bought anything (e.g. a weekly price check) skips
// the inventory_batches insert. Shared by the Products page's combined
// form and the Shopping Trip resolve flow.
export async function POST(request: NextRequest) {
  const body = await request.json();
  const rawName = typeof body.name === "string" ? body.name.trim() : "";
  const name = toTitleCase(rawName);
  const { store, aisle, price, barcode, category, quantity, unit, purchaseDate, expiryDate } =
    body;

  if (!name || !store) {
    return NextResponse.json({ error: "name and store are required" }, { status: 400 });
  }
  if (store !== "Walmart" && store !== "HEB") {
    return NextResponse.json({ error: "store must be 'Walmart' or 'HEB'" }, { status: 400 });
  }
  const logsPurchase = quantity != null || unit;
  if (logsPurchase && (!quantity || quantity <= 0 || !unit)) {
    return NextResponse.json(
      { error: "quantity (> 0) and unit must be given together to log a purchase" },
      { status: 400 },
    );
  }

  const supabase = createAdminClient();

  const existing = await findMatchingProduct(supabase, name, store);
  const { data: product, error: upsertError } = existing
    ? await supabase
        .from("products")
        .update({
          name: moreSpecificName(existing.name, name),
          aisle: aisle ?? null,
          price: price ?? null,
          category: category ?? existing.category,
          last_updated: new Date().toISOString(),
          ...(barcode ? { barcode } : {}),
        })
        .eq("id", existing.id)
        .select()
        .single()
    : await supabase
        .from("products")
        .upsert(
          {
            name,
            store,
            aisle: aisle ?? null,
            price: price ?? null,
            category: category ?? null,
            last_updated: new Date().toISOString(),
            ...(barcode ? { barcode } : {}),
          },
          { onConflict: "name,store" },
        )
        .select()
        .single();

  if (upsertError) {
    return NextResponse.json({ error: upsertError.message }, { status: 500 });
  }

  if (price != null) {
    const { error: historyError } = await supabase
      .from("price_history")
      .insert({ product_id: product.id, price });

    if (historyError) {
      return NextResponse.json({ error: historyError.message }, { status: 500 });
    }
  }

  if (!logsPurchase) {
    return NextResponse.json({ product, batch: null });
  }

  const { data: batch, error: batchError } = await supabase
    .from("inventory_batches")
    .insert({
      product_id: product.id,
      quantity_remaining: quantity,
      unit,
      purchase_date: purchaseDate ?? new Date().toISOString(),
      expiry_date: expiryDate ?? null,
    })
    .select()
    .single();

  if (batchError) {
    return NextResponse.json({ error: batchError.message }, { status: 500 });
  }

  return NextResponse.json({ product, batch });
}
