import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRODUCT_CATEGORIES } from "@/lib/inventory/productCategories";

// User-created categories (on top of the fixed PRODUCT_CATEGORIES list),
// stored in `custom_categories` so they sync across devices instead of
// living in localStorage. GET also folds in any category already assigned
// to a product but missing from the table - covers rows categorized before
// this table existed, or via a path that doesn't go through POST below.
export async function GET() {
  const supabase = createAdminClient();

  const [{ data: custom, error: customError }, { data: products, error: productsError }] =
    await Promise.all([
      supabase.from("custom_categories").select("name").order("name"),
      supabase.from("products").select("category"),
    ]);

  if (customError) return NextResponse.json({ error: customError.message }, { status: 500 });
  if (productsError) return NextResponse.json({ error: productsError.message }, { status: 500 });

  const known = new Set<string>(PRODUCT_CATEGORIES as readonly string[]);
  const names = new Set<string>(custom?.map((c) => c.name) ?? []);
  for (const p of products ?? []) {
    if (p.category && !known.has(p.category)) names.add(p.category);
  }

  return NextResponse.json({ categories: [...names].sort((a, b) => a.localeCompare(b)) });
}

export async function POST(request: Request) {
  const body = await request.json();
  const name = typeof body.name === "string" ? body.name.trim() : "";

  if (!name) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }
  if ((PRODUCT_CATEGORIES as readonly string[]).some((c) => c.toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ error: `"${name}" is already a built-in category.` }, { status: 409 });
  }

  const supabase = createAdminClient();

  // custom_categories.name is a primary key, so an exact repeat upserts
  // into the same row - but a case-only variant ("snacks" vs "Snacks")
  // has a different primary key and would otherwise create a second,
  // visually-duplicate category. Checked here instead of relying on the
  // client's state, which can be stale across tabs/devices.
  const { data: existing, error: existingError } = await supabase
    .from("custom_categories")
    .select("name");
  if (existingError) {
    return NextResponse.json({ error: existingError.message }, { status: 500 });
  }
  const caseInsensitiveMatch = existing?.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (caseInsensitiveMatch && caseInsensitiveMatch.name !== name) {
    return NextResponse.json(
      { error: `"${caseInsensitiveMatch.name}" already exists.` },
      { status: 409 },
    );
  }

  const { error } = await supabase.from("custom_categories").upsert({ name });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, name });
}
