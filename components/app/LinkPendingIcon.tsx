"use client";

import { LoaderCircle } from "lucide-react";
import { useLinkStatus } from "next/link";

/**
 * A link's icon that turns into the app's working spinner while its page is on the way.
 *
 * For links whose page has nothing to show in the meantime (a Calendar month: same page, new
 * month, no loading screen), so the click is acknowledged at once rather than looking ignored
 * until the new month arrives. The swap waits 120ms (`link-pending` in TransitionStyles), so a
 * page that comes back at once, kept or prefetched, never flashes it. Must sit inside the <Link>.
 */
export function LinkPendingIcon({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  if (!pending) return children;
  return (
    <span className="relative inline-flex">
      <span className="link-pending-hide inline-flex">{children}</span>
      <span className="link-pending-show absolute inset-0 inline-flex items-center justify-center">
        <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
      </span>
    </span>
  );
}
