import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractReceipt } from "@/lib/receipts/extractReceipt";
import { matchReceiptItems } from "@/lib/receipts/matchReceiptItems";
import { isStoreName } from "@/lib/inventory/stores";

// Reads a receipt photo and returns every detected line item pre-matched
// against the catalog (learned alias -> live product match -> AI guess),
// but writes nothing - the scan page's review table is the only thing
// that can turn this into a commit (POST /api/receipts/commit), so a bad
// OCR read or a wrong AI guess never silently touches real data.
export async function POST(request: NextRequest) {
  const { imageBase64, mimeType, store } = await request.json();
  if (!imageBase64 || !mimeType) {
    return NextResponse.json(
      { error: "imageBase64 and mimeType are required" },
      { status: 400 },
    );
  }
  if (!isStoreName(store)) {
    return NextResponse.json({ error: "store must be a supported store" }, { status: 400 });
  }

  const extracted = await extractReceipt(imageBase64, mimeType);
  if (!extracted) {
    return NextResponse.json(
      { error: "Could not read any line items from this receipt - try a clearer photo or enter items manually." },
      { status: 422 },
    );
  }

  const supabase = createAdminClient();
  const items = await matchReceiptItems(supabase, extracted.items, store);

  return NextResponse.json({ store: extracted.store, date: extracted.date, items });
}
