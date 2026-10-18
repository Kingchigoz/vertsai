"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createRouteFreshnessState, observeActionFetch, registerDataSavedPoster, registerRouteFreshness } from "@/lib/route-freshness";

/** How long the browser keeps a visited page (next.config.ts, experimental.staleTimes.dynamic). */
export const KEPT_FOR_MS = 300_000;

/**
 * Keep visited pages warm without refreshing just because time passed.
 *
 * Own saves: Next wipes kept pages on any revalidating Server Action. Observe those responses
 * to tell other browser tabs on this device that data changed (F1b). Receiving tabs refresh
 * once on their next pathname/search change or when becoming visible, then clear the flag.
 * BroadcastChannel does not deliver a tab's own messages back to it.
 * Other devices can remain up to KEPT_FOR_MS stale, as accepted in decision D-TF1.
 */
export function RouteFreshness() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const freshness = useRef(createRouteFreshnessState());

  useEffect(() => registerRouteFreshness(freshness.current), []);

  useEffect(() => {
    if (typeof window.BroadcastChannel === "undefined") return;
    let channel: BroadcastChannel;
    try {
      channel = new window.BroadcastChannel("vertsai-data");
    } catch {
      return;
    }
    let active = true;
    const originalFetch = window.fetch;
    const poster = () => {
      if (active) channel.postMessage({ type: "saved", at: Date.now() });
    };
    const observedFetch = observeActionFetch(originalFetch, poster);
    const unregister = registerDataSavedPoster(poster);
    channel.onmessage = (event: MessageEvent) => {
      if (event.data?.type === "saved") freshness.current.markDirty();
    };
    window.fetch = observedFetch;
    return () => {
      active = false;
      unregister();
      channel.onmessage = null;
      channel.close();
      if (window.fetch === observedFetch) window.fetch = originalFetch;
    };
  }, []);

  useEffect(() => {
    if (freshness.current.consumeOnNavigate()) router.refresh();
  }, [pathname, search, router]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (freshness.current.consumeOnVisible(document.visibilityState === "visible")) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [router]);

  return null;
}
