"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** How long the browser keeps a visited page (next.config.ts, experimental.staleTimes.dynamic). */
export const KEPT_FOR_MS = 300_000;

/** A kept page older than this brings itself up to date in the background when shown. */
export const REFRESH_AFTER_MS = 30_000;

/**
 * Pages come back instantly, then bring themselves up to date.
 *
 * Next keeps a visited page for a few minutes (next.config.ts), so returning to a tab, or
 * stepping back and forward, draws it at once from what the trader last saw instead of a
 * loading screen. A page left less than half a minute ago is shown exactly as it was. One kept
 * longer may be out of date if anything changed meanwhile (an import finishing, a save in
 * another tab), so it asks the server for the current one as soon as it is shown:
 * router.refresh() replaces it in place, with no loading screen, and keeps everything on the
 * page as it is (scroll, open panels, a draft).
 *
 * Why not refresh every time: in this Next version a refresh also drops every other kept page
 * (refresh-reducer: invalidateBfCache), so refreshing on each return would send the next tab
 * back to its loading screen. A save that changes data already drops the kept pages
 * (revalidatePath), so the next visit after one fetches fresh anyway.
 */
export function RouteFreshness() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  /* When each page was last drawn by the server, as far as this tab knows. */
  const fetchedAt = useRef(new Map<string, number>());

  useEffect(() => {
    const fetched = fetchedAt.current;
    const url = search ? `${pathname}?${search}` : pathname;
    const now = Date.now();
    const last = fetched.get(url);
    /* A first visit, or one that drew its own loading screen: the server is drawing it now. */
    if (last === undefined || now - last > KEPT_FOR_MS || document.querySelector("[data-route-loading]")) {
      fetched.set(url, now);
      return;
    }
    /* Kept, and recent enough to show as it was. */
    if (now - last <= REFRESH_AFTER_MS) return;
    /* Kept for a while: show it, and fetch the current one behind it. That drops the other kept pages. */
    fetched.clear();
    fetched.set(url, now);
    router.refresh();
  }, [pathname, search, router]);

  return null;
}
