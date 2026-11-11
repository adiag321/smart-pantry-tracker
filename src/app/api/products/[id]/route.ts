import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";

// Deleting a product cascades to its inventory_batches and price_history
// rows (ON DELETE CASCADE, set up in 0001_init_schema.sql) - a full,
// permanent removal rather than a soft-delete, by explicit user choice.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = createAdminClient();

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

  const supabase = createAdminClient();
  const updates: Database["public"]["Tables"]["products"]["Update"] = {
    last_updated: new Date().toISOString(),
  };

  if (category !== undefined) updates.category = category;
  if (name !== undefined) updates.name = name;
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
