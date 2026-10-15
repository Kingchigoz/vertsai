"use client";

import { usePathname } from "next/navigation";

import { firstMatchingRoute } from "@/lib/route-pattern";

/**
 * A section's loading screen, standing in for the section's nested pages too.
 *
 * Next prepares a route only down to its first loading boundary, so on the way from anywhere
 * else to a nested page (Add trade, a trade, Start a focus, Add account) it is the section's
 * boundary that shows first, not the nested page's own. Drawing the section's frame there (the
 * list, or its first run) and then the nested page puts the wrong screen up for a moment and
 * moves the heading. So the section's boundary is given each nested page's own frame, the very
 * one that page's loading.tsx draws, and shows the one for the address being opened.
 *
 * `routes` are tried in order (lib/route-pattern: "*" is one segment, so fixed names go
 * first); an address none of them matches gets the section's own frame (`children`).
 */
export function NestedRouteLoading({ routes, children }: { routes: { pattern: string; label: string; frame: React.ReactNode }[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const match = firstMatchingRoute(
    pathname,
    routes.map((route) => route.pattern),
  );
  if (match < 0) return children;
  /* Marked as a loading screen like every other (components/app/RouteFreshness reads it). */
  return (
    <div data-route-loading={routes[match]!.label} className="contents">
      {routes[match]!.frame}
    </div>
  );
}
