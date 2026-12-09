import { NextResponse } from "next/server";
import { ANDROID_APP } from "@/lib/app-download";

/**
 * Sends the visitor to the Play Store listing. Kept as a redirect so the QR
 * code and every link already shared for the old APK keep working.
 */
export function GET() {
  const response = NextResponse.redirect(ANDROID_APP.playStoreUrl, 307);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
