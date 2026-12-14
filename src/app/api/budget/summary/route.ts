import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Spend tracking off purchase_log (migration 0012), populated by every
// POST /api/inventory call. Rows with a null `total` (product had no price
// on file at purchase time) are counted toward purchase counts but
// excluded from the dollar totals - there's nothing to sum for them, and
// silently treating null as 0 would understate spend without saying so.
export async function GET() {
  const supabase = createAdminClient();

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const { data, error } = await supabase
    .from("purchase_log")
    .select("total, purchased_at, products(name, store)")
    .gte("purchased_at", thirtyDaysAgo.toISOString())
    .order("purchased_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const last7Days = data.filter((p) => new Date(p.purchased_at) >= sevenDaysAgo);

  const sumTotals = (rows: typeof data) =>
    rows.reduce((sum, p) => sum + (p.total ?? 0), 0);

  const recent = data.slice(0, 15).map((p) => ({
    productName: p.products?.name ?? "Unknown product",
    store: p.products?.store ?? null,
    total: p.total,
    purchasedAt: p.purchased_at,
  }));

  return NextResponse.json({
    last7Days: { total: sumTotals(last7Days), count: last7Days.length },
    last30Days: { total: sumTotals(data), count: data.length },
    recent,
  });
}
