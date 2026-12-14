import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// CRUD for the ingredient_aliases table (migration 0009) - lets new
// near-duplicate ingredient/product names (e.g. "Fried Onions" -> "Onion")
// get folded together by adding a row here instead of a code deploy.
// token is the whole-word match (matched case-insensitively, with an
// optional trailing "s" - see canonicalIngredientName); display_name is
// optional and only needed when the fixed name should win over whichever
// contributing name is longest.
export async function GET() {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("ingredient_aliases")
    .select("*")
    .order("token");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ aliases: data });
}

export async function POST(request: Request) {
  const body = await request.json();
  const token = typeof body.token === "string" ? body.token.trim().toLowerCase() : "";
  const displayName =
    typeof body.displayName === "string" && body.displayName.trim()
      ? body.displayName.trim()
      : null;

  if (!token) {
    return NextResponse.json({ error: "token is required" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("ingredient_aliases")
    .upsert({ token, display_name: displayName });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, token, displayName });
}
