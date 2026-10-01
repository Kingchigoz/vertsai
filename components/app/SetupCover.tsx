"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * The chart that represents a setup in the Playbook list.
 *
 * Small on purpose. A playbook is a reference a trader scans to find the setup they are
 * looking at, and one thumbnail is enough to recognise it — any larger and the library
 * becomes a gallery, which is a different and less useful page.
 *
 * A plain img: this is already the server-made WebP preview, a few tens of kilobytes, so
 * next/image would only re-optimise it for no gain. Its signed link stays the same for a
 * thirty-minute window (previewLinkWindow), and the object is stored immutable, so a return
 * visit draws it from the browser's cache. Object-cover means a 5K landscape capture and a
 * tall phone screenshot both fill the same box without distorting.
 *
 * Lazy by default, so a long playbook fetches only what is scrolled near; the first visible
 * row is `priority`, fetched with the page instead of after it.
 *
 * The signed link is short-lived by design, so an expired one refreshes the route once
 * rather than leaving a broken tile in front of somebody who left the tab open.
 */
export function SetupCover({
  src,
  alt,
  className,
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const router = useRouter();
  const expired = useRef(false);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      onError={() => {
        if (expired.current) return;
        expired.current = true;
        router.refresh();
      }}
      className={className}
    />
  );
}
