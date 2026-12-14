import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Next.js already decodes dynamic segment params - decoding again here
// would double-decode and throw URIError on a token containing a literal
// "%" (same bug class fixed in the categories delete route).
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const supabase = createAdminClient();

  const { error } = await supabase
    .from("ingredient_aliases")
    .delete()
    .eq("token", token);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
