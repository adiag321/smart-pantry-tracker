import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mergeDuplicateProducts } from "@/lib/inventory/mergeDuplicateProducts";

// Manual price/aisle entry (PRD section 3A). Replaces the automated scraper
// pipeline: Walmart and H-E-B both block headless-browser access outright
// (confirmed via live testing - press-and-hold/Akamai bot challenges before
// any page content loads), so price data is entered by hand instead.
// Writes go through /api/products/resolve (also handles the optional
// inventory-logging half of the Products page's combined form).
//
// Duplicates (e.g. "Milk" and "Great Value Whole Milk" both added
// separately) are merged automatically on every read rather than requiring
// a manual "merge duplicates" action - the catalog should never show the
// same item twice.
export async function GET() {
  const supabase = createAdminClient();
  await mergeDuplicateProducts(supabase);
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .order("store")
    .order("name");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Tags each product with whether it currently has stock on hand, so the
  // catalog can show "already in inventory" without a second round-trip -
  // a product counts as in-stock if any of its batches still has
  // quantity_remaining > 0.
  const { data: stockedBatches, error: batchesError } = await supabase
    .from("inventory_batches")
    .select("product_id")
    .gt("quantity_remaining", 0);

  if (batchesError) {
    return NextResponse.json({ error: batchesError.message }, { status: 500 });
  }

  const inStockIds = new Set(stockedBatches.map((b) => b.product_id));
  const products = data.map((p) => ({ ...p, inInventory: inStockIds.has(p.id) }));

  return NextResponse.json({ products });
}
