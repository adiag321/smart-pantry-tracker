import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ingestRecipeFromUrl } from "@/lib/recipes/ingestFromUrl";

export async function GET() {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recipes")
    .select("*, recipe_ingredients(*)")
    .order("title");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ recipes: data });
}

export async function POST(request: NextRequest) {
  const { url } = await request.json();
  if (!url || typeof url !== "string") {
    return NextResponse.json({ error: "url is required" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const result = await ingestRecipeFromUrl(supabase, url);

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ recipe: result.recipe, cached: result.cached });
}
