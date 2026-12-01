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
