import { NextResponse } from "next/server";

import { getActivePlayProductIds } from "@/app/lib/services/googlePlayService";

// Which Play products are buyable right now — the Play Store app shows
// Buy only for these (see usePlayProductAvailable). Public: product ids
// are not secret, and the server caches Google's answer.
export async function GET() {
  const productIds = await getActivePlayProductIds();

  return NextResponse.json(
    { success: productIds !== null, productIds: productIds ?? [] },
    { headers: { "Cache-Control": "no-store" } }
  );
}
