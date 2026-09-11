import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/auth/constants";

/**
 * Optimistic gate for the private application.
 *
 * This only asks whether a session cookie is present — no crypto, no Admin SDK, no
 * network. The Next docs note that proxy may be deployed to a CDN and should not rely
 * on shared modules, and verifying properly here would mean a signature check plus
 * Google public-key fetches on every matched request.
 *
 * The authoritative check lives in app/app/layout.tsx, which verifies the cookie with
 * Firebase Admin before rendering anything. A forged or expired cookie gets past this
 * proxy and is rejected there; it never yields access.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  const intended = request.nextUrl.pathname + request.nextUrl.search;

  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("next", intended);

  return NextResponse.redirect(url, 307);
}

export const config = {
  matcher: "/app/:path*",
};
