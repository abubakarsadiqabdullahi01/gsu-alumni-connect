/**
 * Single source of truth for where the landing page sends Android users.
 *
 * Since 2026-12-09 that is the Google Play listing (Nigeria only for now), so
 * installs come with automatic updates and no "allow unknown sources" step.
 * The APK in the bucket (`scripts/publish-android-apk.ts`) is no longer linked
 * and `NEXT_PUBLIC_ANDROID_APK_URL` is not read.
 */

export const ANDROID_APP = {
  packageId: "com.gsualumni.connect",
  playStoreUrl: "https://play.google.com/store/apps/details?id=com.gsualumni.connect",
  /** minSdk 24 — see mobile/build/app/outputs/apk/release/output-metadata.json. */
  minAndroidVersion: "7.0",
  /**
   * The one link we hand out: on the landing page, in the QR code, in emails.
   * It redirects, which is how links printed for the old APK now reach the
   * Play Store listing.
   */
  downloadPath: "/api/download/android",
} as const;

/** Absolute URL for the QR code. Falls back to the caller's own origin. */
export function buildAndroidDownloadUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}${ANDROID_APP.downloadPath}`;
}
