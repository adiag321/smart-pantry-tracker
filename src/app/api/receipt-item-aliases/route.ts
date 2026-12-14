import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Read-only listing for the receipt_item_aliases table (migration 0014) -
// writes only ever happen via POST /api/receipts/commit, which learns a
// mapping as a side effect of a confirmed scan-review line, never through
// this route directly. Joins the product name so the admin page can show
// "GV Whole Milk (Walmart) -> Milk" without a second round trip.
export async function GET() {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("receipt_item_aliases")
    .select("id, raw_text, store, created_at, products(name)")
    .order("store")
    .order("raw_text");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ aliases: data });
}
