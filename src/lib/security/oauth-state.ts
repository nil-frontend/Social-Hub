import crypto from "crypto";
import type { NextRequest, NextResponse } from "next/server";

/**
 * Generates a cryptographically secure random OAuth CSRF state nonce.
 */
export function generateOAuthState(): string {
  return crypto.randomBytes(24).toString("hex");
}

/**
 * Compares the OAuth `state` query parameter against the stored HttpOnly cookie
 * in constant time to prevent timing side-channels.
 */
export function verifyOAuthStateCookie(
  request: NextRequest,
  cookieName: string,
  stateParam: string | null
): boolean {
  const storedState = request.cookies.get(cookieName)?.value;
  if (!storedState || !stateParam) {
    return false;
  }

  const a = Buffer.from(storedState, "utf8");
  const b = Buffer.from(stateParam, "utf8");
  if (a.length !== b.length) {
    return false;
  }

  return crypto.timingSafeEqual(a, b);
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
