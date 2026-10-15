/**
 * Whether an address is one of a section's nested pages, by a simple pattern: segments
 * separated by "/", where "*" stands for exactly one segment (an id). "/app/trades/*" matches
 * "/app/trades/abc" but not "/app/trades" or "/app/trades/abc/edit". A trailing slash is ignored.
 */
export function matchesRoute(pathname: string, pattern: string): boolean {
  const path = pathname.replace(/\/+$/u, "").split("/");
  const want = pattern.replace(/\/+$/u, "").split("/");
  return path.length === want.length && want.every((segment, i) => segment === "*" || segment === path[i]);
}

/** The first pattern the address matches, in the order given (put fixed names before "*"). */
export function firstMatchingRoute(pathname: string, patterns: readonly string[]): number {
  return patterns.findIndex((pattern) => matchesRoute(pathname, pattern));
}
