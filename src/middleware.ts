import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";
import {
  hasSupabaseAuthCookie,
  isStaleAuthSessionError,
  isSupabaseAuthTokenCookie,
} from "@/lib/supabase/auth-cookies";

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
    "/settings",
  ];
  const pathname = request.nextUrl.pathname;
  const isProtectedPath = protectedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const isLoginPath = pathname === "/login";
  const isApiOrAuthCallback =
    pathname.startsWith("/api/") || pathname.startsWith("/auth/");
  const hasAuthCookies = hasSupabaseAuthCookie(request.cookies.getAll());

  // Fast-path: Skip Supabase auth checks for API/auth callbacks and public routes
  // that carry no Supabase session cookies.
  if (isApiOrAuthCallback || (!isProtectedPath && !isLoginPath && !hasAuthCookies)) {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const trustedOrigin = resolveTrustedRequestOrigin(request.headers, request.nextUrl.origin);

  // Fail-closed on protected routes when Supabase configuration is absent
  if (!supabaseUrl || !supabaseKey) {
    console.error(
      "Middleware error: NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is not defined."
    );
    if (isProtectedPath) {
      const loginUrl = new URL("/login", trustedOrigin);
      loginUrl.searchParams.set("redirectTo", pathname);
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

    // Redirect unauthenticated requests away from protected routes to /login
    if (isProtectedPath && !user) {
      const loginUrl = new URL("/login", trustedOrigin);
      loginUrl.searchParams.set("redirectTo", pathname);
      return redirectWithCookies(loginUrl, response);
    }

    // Redirect authenticated requests away from /login to /dashboard
    if (isLoginPath && user) {
      return redirectWithCookies(new URL("/dashboard", trustedOrigin), response);
    }
  } catch (err) {
    console.error("Middleware Supabase execution error:", err);
    if (isStaleAuthSessionError(err)) {
      response = applyClearedAuthCookies(request, response);
    }
    if (isProtectedPath) {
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
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
