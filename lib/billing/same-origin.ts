import type { NextRequest } from "next/server";

/**
 * CSRF lock for the billing forms, the same rule app/api/auth/session uses: a request
 * that starts Checkout or opens the portal must come from a Vertsai page.
 */
export function isSameOrigin(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";

  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}
