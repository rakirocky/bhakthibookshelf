import { NextResponse } from "next/server";

import { getCustomerSession } from "@/app/lib/auth/getCustomerSession";
import { GiftService, normaliseGiftCode } from "@/app/lib/services/giftService";
import { checkRequestRateLimit, getClientIp } from "@/app/lib/services/requestRateLimitService";

/** POST { code } — puts the gift code's book in the signed-in customer's library. */
export async function POST(request: Request) {
  const session = await getCustomerSession();
  if (!session) {
    return NextResponse.json({ success: false, reason: "signin" }, { status: 401 });
  }

  // guessing codes: 10 tries per 10 minutes per account and per network
  for (const key of [`gift:c:${session.customerId}`, `gift:ip:${getClientIp(request)}`]) {
    const limit = checkRequestRateLimit(key, { max: 10, windowMs: 10 * 60 * 1000 });
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, reason: "too_many" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }
  }

  let body: { code?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, reason: "invalid" }, { status: 400 });
  }
  const code = typeof body.code === "string" ? normaliseGiftCode(body.code) : null;
  if (!code) {
    return NextResponse.json({ success: false, reason: "invalid" }, { status: 400 });
  }

  try {
    const result = await GiftService.redeem(code, session.customerId);
    if (!result.ok) {
      console.log(`[gift-redeem] customer ${session.customerId} code ${code}: ${result.reason}`);
      return NextResponse.json({ success: false, reason: result.reason }, { status: 409 });
    }
    console.log(`[gift-redeem] customer ${session.customerId} redeemed ${code} → book ${result.book.id}`);
    return NextResponse.json({ success: true, book: result.book });
  } catch (error) {
    console.error("[gift-redeem]", error);
    return NextResponse.json({ success: false, reason: "error" }, { status: 500 });
  }
}
