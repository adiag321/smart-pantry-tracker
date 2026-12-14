import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Clears a product's inventory_batches rows without touching the product
// record itself - the "remove from inventory" action on the Inventory page.
// Distinct from DELETE /api/products/[id], which permanently deletes the
// catalog entry (and cascades to price_history too); this only empties
// what's on hand so the product stays in the catalog to be re-stocked later.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> },
) {
  const { productId } = await params;
  const supabase = createAdminClient();

  const { error } = await supabase
    .from("inventory_batches")
    .delete()
    .eq("product_id", productId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
