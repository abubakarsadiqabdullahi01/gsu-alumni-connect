import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The second check on activation.
 *
 * Every imported account's default password is derived from its registration
 * number, and the Association has chosen to keep that formula published. On
 * its own it would let anyone who can guess a registration number claim that
 * graduate's account. So a correct default password no longer opens a
 * session: the graduate must also give something the university record holds
 * and the registration number does not reveal: their surname.
 *
 * This used to be the CGPA wherever the record had one, but most graduates
 * never knew theirs to two decimals and got stuck on it. "cgpa" stays in the
 * type because older activations are recorded with it.
 */

export type VerificationMethod = "cgpa" | "surname";

export const LIMITS = {
  /** Failed sign-ins per registration number (or email) before a pause. */
  signInFailuresPerIdentifier: 5,
  /** Failed sign-ins per IP. High on purpose: carriers and campus Wi-Fi share addresses. */
  signInFailuresPerIp: 30,
  signInWindowSeconds: 15 * 60,
  /** Wrong CGPA/surname answers per registration number before activation locks. */
  activationFailuresPerIdentifier: 5,
  activationLockSeconds: 24 * 60 * 60,
  /** Activation attempts of any outcome per IP — a real graduate needs one or two. */
  activationAttemptsPerIp: 10,
  activationIpWindowSeconds: 60 * 60,
  activationTokenSeconds: 10 * 60,
} as const;

// ── Matching ────────────────────────────────────────────────────────────────

/** Case, spaces, hyphens, apostrophes and accents are not what makes a name. */
function normaliseName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s\-'‘’`]/g, "");
}

/**
 * The surname as the university recorded it: its own column where the sheet
 * had one (6,893 records), otherwise the first word of the full name.
 */
export function recordedSurname(graduate: { surname: string | null; fullName: string }): string {
  return graduate.surname?.trim() || graduate.fullName.trim().split(/\s+/)[0] || "";
}

/**
 * Where the record has a surname column, only that surname counts. Without one
 * (every CGPA-era sheet) the full name's word order is not certain, so the
 * first or the last word is accepted.
 */
export function surnameMatches(input: string, graduate: { surname: string | null; fullName: string }): boolean {
  const given = normaliseName(input);
  if (!given) return false;
  const words = graduate.fullName.trim().split(/\s+/);
  const accepted = graduate.surname?.trim() ? [recordedSurname(graduate)] : [words[0], words[words.length - 1]];
  return accepted.some((name) => normaliseName(name ?? "") === given);
}

export function methodFor(): VerificationMethod {
  return "surname";
}

// ── Activation token ────────────────────────────────────────────────────────
// Carries a correct default-password sign-in across to the verification step
// without issuing a session in between. Short-lived and bound to one user.

function signingSecret(): string {
  return process.env.BETTER_AUTH_SECRET ?? "";
}

function sign(body: string): string {
  return createHmac("sha256", signingSecret()).update(`activation:${body}`).digest("base64url");
}

export function signActivationToken(userId: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + LIMITS.activationTokenSeconds;
  const body = `${userId}.${expires}`;
  return `${Buffer.from(body).toString("base64url")}.${sign(body)}`;
}

/** The user the token was issued for, or null when forged, altered or expired. */
export function verifyActivationToken(token: string, now = Date.now()): string | null {
  if (!signingSecret() || typeof token !== "string") return null;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;

  const body = Buffer.from(encoded, "base64url").toString();
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  const [userId, expires] = body.split(".");
  if (!userId || !Number.isFinite(Number(expires))) return null;
  if (Math.floor(now / 1000) > Number(expires)) return null;
  return userId;
}

// ── Request context ─────────────────────────────────────────────────────────

export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** What the person is asked for, in words they will recognise. */
export function promptFor(method: VerificationMethod): string {
  return method === "cgpa"
    ? "Enter your CGPA exactly as it appears on your result (for example 3.45)."
    : "Enter your surname exactly as it appears on your university record.";
}
