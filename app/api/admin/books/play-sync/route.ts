import { NextResponse } from "next/server";

import { isGooglePlayConfigured } from "@/app/lib/services/googlePlayService";
import {
  getPlaySyncStatus,
  syncPlayCatalogue,
} from "@/app/lib/services/playCatalogueSync";

// Admin session is enforced by proxy.ts for everything under /api/admin.

async function answer<T extends object>(work: () => Promise<T>) {
  if (!isGooglePlayConfigured()) {
    return NextResponse.json(
      { success: false, message: "Google Play is not set up on this server." },
      { status: 503 }
    );
  }
  try {
    return NextResponse.json({ success: true, ...(await work()) });
  } catch (error) {
    console.error("[play-sync]", error);
    return NextResponse.json(
      { success: false, message: "Google Play could not be reached. Try again in a minute." },
      { status: 502 }
    );
  }
}

export async function GET() {
  return answer(getPlaySyncStatus);
}

export async function POST() {
  return answer(syncPlayCatalogue);
}
