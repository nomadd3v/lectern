import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAppPath, isPublicPath } from "@/lib/public-routes";
import { TENANT_KEY_HEADER, tenantKeyFromHost } from "@/lib/tenant-host";

// The signed-out route list lives in lib/public-routes.ts so proxy, sitemap and
// robots cannot drift apart. Fine-grained approval/role checks live in the (app)
// layouts and server actions; RLS is the actual enforcement layer. The proxy's
// job is session refresh + a coarse redirect so unauthenticated users never
// render the app shell.

export async function proxy(request: NextRequest) {
  // The hidden /dev console was removed 2026-12-08 (ADR-015, the owner). Keep /dev a hard 404.
  if (request.nextUrl.pathname === "/dev" || request.nextUrl.pathname.startsWith("/dev/")) {
    return new NextResponse(null, { status: 404 });
  }

  // Host -> tenant routing key (lib/tenant-host.ts). Always overwritten (or removed) so a
  // client can never smuggle its own x-tenant-key; lib/tenant.ts resolves it to a row.
  const requestHeaders = new Headers(request.headers);
  const tenantKey = tenantKeyFromHost(request.headers.get("host"));
  if (tenantKey) requestHeaders.set(TENANT_KEY_HEADER, tenantKey);
  else requestHeaders.delete(TENANT_KEY_HEADER);

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Always call getUser() on matched routes: it refreshes expiring tokens and
  // writes fresh cookies onto the response (the @supabase/ssr contract).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Signed-out + app route -> sign in. Signed-out + unknown route -> fall
  // through to Next's not-found (a branded page with a way home), not a login
  // wall. Public routes pass either way.
  const pathname = request.nextUrl.pathname;
  if (!user && !isPublicPath(pathname) && isAppPath(pathname)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: [
    // Exclude static assets AND the SEO/PWA files (robots.txt / sitemap.xml /
    // manifest.webmanifest) — the proxy would otherwise redirect signed-out
    // crawlers and the browser's manifest fetch to /login.
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
