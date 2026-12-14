import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { toTitleCase } from "@/lib/format/titleCase";
import { isStoreName } from "@/lib/inventory/stores";

// Deleting a product cascades to its inventory_batches and price_history
// rows (ON DELETE CASCADE, set up in 0001_init_schema.sql) - a full,
// permanent removal rather than a soft-delete, by explicit user choice.
// That cascade means deleting a product currently on hand also wipes its
// real pantry quantity, not just catalog metadata - blocked by default
// (409) unless the caller passes ?force=true, same pattern as the recipe
// delete guard.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const force = new URL(request.url).searchParams.get("force") === "true";
  const supabase = createAdminClient();

  if (!force) {
    const { data: batches, error: batchError } = await supabase
      .from("inventory_batches")
      .select("quantity_remaining")
      .eq("product_id", id)
      .gt("quantity_remaining", 0);
    if (batchError) {
      return NextResponse.json({ error: batchError.message }, { status: 500 });
    }
    const totalRemaining = (batches ?? []).reduce((sum, b) => sum + b.quantity_remaining, 0);
    if (totalRemaining > 0) {
      return NextResponse.json(
        {
          error: `This product currently has ${totalRemaining} unit(s) in your pantry. Deleting it will also remove that stock.`,
          hasStock: true,
        },
        { status: 409 },
      );
    }
  }

  const { error } = await supabase.from("products").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await request.json();
  const { category, name, store, aisle, price } = body;

  if (store !== undefined && !isStoreName(store)) {
    return NextResponse.json({ error: "store must be a supported store" }, { status: 400 });
  }
  if (price !== undefined && price !== null && (typeof price !== "number" || Number.isNaN(price) || price < 0)) {
    return NextResponse.json({ error: "price must be a non-negative number" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const updates: Database["public"]["Tables"]["products"]["Update"] = {
    last_updated: new Date().toISOString(),
  };

  if (category !== undefined) updates.category = category;
  if (name !== undefined) updates.name = typeof name === "string" ? toTitleCase(name.trim()) : name;
  if (store !== undefined) updates.store = store;
  if (aisle !== undefined) updates.aisle = aisle;
  if (price !== undefined) updates.price = price;

  const { data, error } = await supabase
    .from("products")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ product: data });
}
