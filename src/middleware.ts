import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  resolveTrustedRequestOrigin,
  sanitizeInternalRedirectPath,
} from "@/lib/security/origin";
import {
  hasSupabaseAuthCookie,
  isStaleAuthSessionError,
  isSupabaseAuthTokenCookie,
} from "@/lib/supabase/auth-cookies";
import {
  evaluateProfileAccess,
  PROFILE_ACCESS_SELECT,
  type ProfileAccessRow,
} from "@/lib/security/access-policy";

function redirectWithCookies(targetUrl: URL, sourceResponse: NextResponse): NextResponse {
  const redirectResponse = NextResponse.redirect(targetUrl);
  sourceResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie);
  });
  return redirectResponse;
}

function applyClearedAuthCookies(
  request: NextRequest,
  currentResponse: NextResponse
): NextResponse {
  const authCookieNames = request.cookies
    .getAll()
    .map((c) => c.name)
    .filter(isSupabaseAuthTokenCookie);

  if (authCookieNames.length === 0) {
    return currentResponse;
  }

  const existingCookies = currentResponse.cookies.getAll();

  for (const name of authCookieNames) {
    request.cookies.delete(name);
  }

  const nextResponse = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  for (const cookie of existingCookies) {
    nextResponse.cookies.set(cookie);
  }

  for (const name of authCookieNames) {
    nextResponse.cookies.set(name, "", {
      path: "/",
      maxAge: 0,
      sameSite: "lax",
    });
  }

  return nextResponse;
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const protectedPrefixes = [
    "/dashboard",
    "/channels",
    "/upload",
    "/calendar",
    "/analytics",
    "/history",
    "/feedback",
    "/settings",
    "/admin",
    "/oauth/mcp-consent",
  ];
  const pathname = request.nextUrl.pathname;
  const isProtectedPath = protectedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const isStatusPath = pathname === "/account-status";
  const isLoginPath = pathname === "/login";
  const isApiOrAuthCallback =
    pathname.startsWith("/api/") || pathname.startsWith("/auth/");
  const hasAuthCookies = hasSupabaseAuthCookie(request.cookies.getAll());

  // Fast-path: Skip Supabase auth checks for API/auth callbacks and public routes
  // that carry no Supabase session cookies.
  if (
    isApiOrAuthCallback ||
    (!isProtectedPath && !isStatusPath && !isLoginPath && !hasAuthCookies)
  ) {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const trustedOrigin = resolveTrustedRequestOrigin(request.headers, request.nextUrl.origin);

  // Fail-closed on protected or account-status routes when Supabase configuration is absent
  if (!supabaseUrl || !supabaseKey) {
    console.error(
      "Middleware error: NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is not defined."
    );
    if (isProtectedPath || isStatusPath) {
      const loginUrl = new URL("/login", trustedOrigin);
      const returnTarget = sanitizeInternalRedirectPath(
        `${pathname}${request.nextUrl.search}`,
        "/dashboard"
      );
      loginUrl.searchParams.set("redirectTo", returnTarget);
      return NextResponse.redirect(loginUrl);
    }
    return response;
  }

  try {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: Array<{
            name: string;
            value: string;
            options?: Parameters<typeof response.cookies.set>[2];
          }>
        ) {
          const existingCookies = response.cookies.getAll();
          cookiesToSet.forEach(({ name, value }) => {
            if (!value) {
              request.cookies.delete(name);
            } else {
              request.cookies.set(name, value);
            }
          });
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          });
          existingCookies.forEach((cookie) => response.cookies.set(cookie));
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    });

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (!user && isStaleAuthSessionError(error)) {
      response = applyClearedAuthCookies(request, response);
    }

    // Redirect unauthenticated requests away from protected/status routes to /login
    if ((isProtectedPath || isStatusPath) && !user) {
      const loginUrl = new URL("/login", trustedOrigin);
      const returnTarget = sanitizeInternalRedirectPath(
        `${pathname}${request.nextUrl.search}`,
        "/dashboard"
      );
      loginUrl.searchParams.set("redirectTo", returnTarget);
      return redirectWithCookies(loginUrl, response);
    }

    if (user && (isProtectedPath || isStatusPath || isLoginPath)) {
      const { data: profileRow, error: profileErr } = await supabase
        .from("profiles")
        .select(PROFILE_ACCESS_SELECT)
        .eq("id", user.id)
        .maybeSingle();

      if (profileErr) {
        console.error("Middleware profile access check failed:", profileErr);
        if (isProtectedPath) {
          return redirectWithCookies(new URL("/account-status", trustedOrigin), response);
        }
      } else {
        const accessState = evaluateProfileAccess({
          userEmail: user.email,
          userEmailConfirmedAt: user.email_confirmed_at,
          profile: (profileRow as ProfileAccessRow | null) ?? null,
        });

        if (!accessState.allowed) {
          if (isProtectedPath || isLoginPath) {
            return redirectWithCookies(new URL("/account-status", trustedOrigin), response);
          }
        } else {
          if (isStatusPath || isLoginPath) {
            return redirectWithCookies(new URL("/dashboard", trustedOrigin), response);
          }
          if (isAdminPath && !accessState.isAdmin) {
            return redirectWithCookies(new URL("/dashboard", trustedOrigin), response);
          }
        }
      }
    }
  } catch (err) {
    console.error("Middleware Supabase execution error:", err);
    if (isStaleAuthSessionError(err)) {
      response = applyClearedAuthCookies(request, response);
    }
    if (isProtectedPath || isStatusPath) {
      const loginUrl = new URL("/login", trustedOrigin);
      loginUrl.searchParams.set("redirectTo", pathname);
      return redirectWithCookies(loginUrl, response);
    }
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files with extensions (.svg, .png, .jpg, etc.)
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|offline.js|opengraph-image|twitter-image|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
