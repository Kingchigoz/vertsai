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
 * A plain img: this is already the server-made WebP preview, a few tens of kilobytes,
 * so next/image would re-optimise a signed URL that changes every ten minutes for no
 * gain. Object-cover means a 5K landscape capture and a tall phone screenshot both fill
 * the same box without distorting.
 *
 * The signed link is short-lived by design, so an expired one refreshes the route once
 * rather than leaving a broken tile in front of somebody who left the tab open.
 */
export function SetupCover({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const router = useRouter();
  const expired = useRef(false);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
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
