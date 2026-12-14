import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Deletes a custom category - only when no product currently uses it
// (mirrors the old localStorage-only behavior of only allowing empty
// categories to be removed), now enforced against the live product table
// instead of client-held state.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  // Next.js already decodes dynamic segment params - the client also wraps
  // its request URL in encodeURIComponent (pantry/page.tsx), so decoding
  // again here would double-decode and throw URIError on any category name
  // containing a literal "%" (e.g. "50% Off Snacks").
  const { name: decoded } = await params;
  const supabase = createAdminClient();

  const { count, error: countError } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("category", decoded);

  if (countError) {
    return NextResponse.json({ error: countError.message }, { status: 500 });
  }
  if ((count ?? 0) > 0) {
    return NextResponse.json(
      { error: `"${decoded}" still has ${count} product(s) in it.` },
      { status: 409 },
    );
  }

  const { error } = await supabase.from("custom_categories").delete().eq("name", decoded);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
