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
  return NextResponse.json({ products: data });
}
