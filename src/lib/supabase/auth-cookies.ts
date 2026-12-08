/**
 * Helpers for identifying and clearing Supabase SSR session cookies
 * without touching PKCE `-code-verifier` or unrelated app cookies.
 */

export function isSupabaseAuthTokenCookie(name: string): boolean {
  return (
    name.startsWith("sb-") &&
    (name.endsWith("-auth-token") || /-auth-token\.\d+$/.test(name))
  );
}

export function hasSupabaseAuthCookie(
  cookiesList: ReadonlyArray<{ name: string }>
): boolean {
  return cookiesList.some((cookie) => isSupabaseAuthTokenCookie(cookie.name));
}

export function isStaleAuthSessionError(
  error: unknown
): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const err = error as { name?: string; code?: string; message?: string };
  if (err.name === "AuthRetryableFetchError") {
    return false;
  }

  const code = err.code || "";
  if (
    code === "refresh_token_not_found" ||
    code === "session_not_found" ||
    code === "bad_jwt"
  ) {
    return true;
  }

  if (error instanceof SyntaxError) {
    return true;
  }

  return /refresh token|invalid jwt|session.*not found|unexpected token|invalid utf-8|base64/i.test(
    err.message || ""
  );
}
