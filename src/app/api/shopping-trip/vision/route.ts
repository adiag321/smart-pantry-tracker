import { NextResponse, type NextRequest } from "next/server";
import { extractPriceAisle } from "@/lib/vision/extractPriceAisle";

// Thin HTTP wrapper around extractPriceAisle.ts (PRD section 3L) - the
// Gemini SDK call has to happen server-side (API key), so the Shopping
// Trip page uploads its captured photo here rather than calling the lib
// function directly.
export async function POST(request: NextRequest) {
  const { imageBase64, mimeType } = await request.json();
  if (!imageBase64 || !mimeType) {
    return NextResponse.json(
      { error: "imageBase64 and mimeType are required" },
      { status: 400 },
    );
  }

  const result = await extractPriceAisle(imageBase64, mimeType);
  if (!result) {
    return NextResponse.json(
      { error: "Could not read price/aisle from this photo - enter manually." },
      { status: 422 },
    );
  }

  return NextResponse.json(result);
}
