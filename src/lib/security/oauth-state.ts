import crypto from "crypto";
import type { NextRequest, NextResponse } from "next/server";

function getOAuthStateSecret(): string {
  const secret =
    process.env.TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    (process.env.NODE_ENV !== "production" ? "social-hub-dev-oauth-state-key" : "");
  if (!secret) {
    throw new Error("Missing server signing secret for OAuth CSRF state.");
  }
  return secret;
}

function signOAuthNonce(nonce: string, userId: string): string {
  return crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(`${userId}:${nonce}`)
    .digest("hex");
}

/**
 * Generates an OAuth CSRF state token cryptographically bound to `userId`.
 */
export function generateOAuthState(userId?: string): string {
  const nonce = crypto.randomBytes(24).toString("hex");
  if (!userId) return nonce;
  const sig = signOAuthNonce(nonce, userId);
  return `${nonce}.${sig}`;
}

/**
 * Compares the OAuth `state` query parameter against the stored HttpOnly cookie
 * in constant time and verifies the HMAC binding to the authenticated `userId`.
 */
export function verifyOAuthStateCookie(
  request: NextRequest,
  cookieName: string,
  stateParam: string | null,
  expectedUserId?: string
): boolean {
  const storedState = request.cookies.get(cookieName)?.value;
  if (!storedState || !stateParam) {
    return false;
  }

  const a = Buffer.from(storedState, "utf8");
  const b = Buffer.from(stateParam, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  if (expectedUserId) {
    const parts = storedState.split(".");
    if (parts.length !== 2) return false;
    const [nonce, providedSig] = parts;
    const expectedSig = signOAuthNonce(nonce, expectedUserId);
    const sigBufA = Buffer.from(providedSig, "utf8");
    const sigBufB = Buffer.from(expectedSig, "utf8");
    if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
      return false;
    }
  }

  return true;
}

/**
 * Applies strict no-store cache headers and sets a short-lived HttpOnly CSRF state cookie.
 */
export function attachOAuthStateCookie(
  response: NextResponse,
  cookieName: string,
  state: string
): void {
  response.headers.set(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"
  );
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");

  response.cookies.set(cookieName, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
}

/**
 * Deletes an OAuth CSRF state cookie (always call on both success and failure redirects).
 */
export function clearOAuthStateCookie(response: NextResponse, cookieName: string): void {
  response.cookies.set(cookieName, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
}

export const PASSWORD_RECOVERY_COOKIE_NAME = "sh_pw_recovery";
export const DPDP_CONSENT_COOKIE_NAME = "sh_dpdp_consent";
const PASSWORD_RECOVERY_TTL_MS = 10 * 60 * 1000;

function signRecoveryPayload(userId: string, expiresAtStr: string, nonce: string): string {
  return crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(`pw_recovery:${userId}:${expiresAtStr}:${nonce}`)
    .digest("hex");
}

/**
 * Generates a short-lived HMAC proof cookie value bound to `userId` after
 * Supabase Auth verifies a legitimate password recovery link.
 */
export function createPasswordRecoveryProof(userId: string): string {
  const expiresAtStr = String(Date.now() + PASSWORD_RECOVERY_TTL_MS);
  const nonce = crypto.randomBytes(16).toString("hex");
  const sig = signRecoveryPayload(userId, expiresAtStr, nonce);
  return `${expiresAtStr}.${nonce}.${sig}`;
}

/**
 * Extracts the random nonce portion of a password recovery proof token for
 * single-use replay prevention.
 */
export function extractPasswordRecoveryNonce(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !/^[a-f0-9]{16,64}$/i.test(parts[1])) {
    return null;
  }
  return parts[1];
}

/**
 * Verifies the password recovery HMAC proof cookie in constant time.
 */
export function verifyPasswordRecoveryProof(
  token: string | undefined,
  expectedUserId: string
): boolean {
  if (!token || !expectedUserId) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;

  const [expiresAtStr, nonce, providedSig] = parts;
  if (!/^\d+$/.test(expiresAtStr) || !/^[a-f0-9]+$/i.test(nonce)) {
    return false;
  }

  const expiresAtMs = Number(expiresAtStr);
  if (!Number.isFinite(expiresAtMs) || Date.now() > expiresAtMs) {
    return false;
  }

  const expectedSig = signRecoveryPayload(expectedUserId, expiresAtStr, nonce);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Generates an HMAC-signed short-lived DPDP 18+ consent proof for OAuth sign-up.
 */
export function createDpdpConsentToken(): string {
  const consentedAt = String(Date.now());
  const nonce = crypto.randomBytes(12).toString("hex");
  const sig = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(`dpdp_consent:${consentedAt}:${nonce}`)
    .digest("hex");
  return `${consentedAt}.${nonce}.${sig}`;
}

/**
 * Verifies an HMAC-signed DPDP 18+ consent cookie token and returns the consent timestamp.
 */
export function verifyDpdpConsentToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [consentedAt, nonce, providedSig] = parts;
  if (!/^\d+$/.test(consentedAt) || !/^[a-f0-9]+$/i.test(nonce)) {
    return null;
  }
  const ts = Number(consentedAt);
  if (!Number.isFinite(ts) || Date.now() - ts > PASSWORD_RECOVERY_TTL_MS) {
    return null;
  }
  const expectedSig = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(`dpdp_consent:${consentedAt}:${nonce}`)
    .digest("hex");
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return new Date(ts).toISOString();
}
