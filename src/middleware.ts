import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveTrustedRequestOrigin } from "@/lib/security/origin";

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

  // Fast-path: Skip middleware auth logic on public routes (like /, /api/auth/...)
  if (!isProtectedPath && !isLoginPath) {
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
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    });

    const {
      data: { user },
    } = await supabase.auth.getUser();

    // Redirect unauthenticated requests away from protected routes to /login
    if (isProtectedPath && !user) {
      const loginUrl = new URL("/login", trustedOrigin);
      loginUrl.searchParams.set("redirectTo", pathname);
      return NextResponse.redirect(loginUrl);
    }

    // Redirect authenticated requests away from /login to /dashboard
    if (isLoginPath && user) {
      return NextResponse.redirect(new URL("/dashboard", trustedOrigin));
    }
  } catch (err) {
    console.error("Middleware Supabase execution error:", err);
    if (isProtectedPath) {
      const loginUrl = new URL("/login", trustedOrigin);
      loginUrl.searchParams.set("redirectTo", pathname);
      return NextResponse.redirect(loginUrl);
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
