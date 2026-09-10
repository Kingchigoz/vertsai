import Image from "next/image";

import { cn } from "@/lib/cn";

/**
 * A photograph beside a page headline.
 *
 * Blended, not framed — no border, no rounded corner, no card. The left edge melts
 * into the text column and the top and bottom settle into the page, the same way the
 * homepage hero dissolves into its ground.
 *
 * Fixed heights rather than an aspect ratio: tied to the column width these panels
 * grew past 580px on a wide screen and made the hero taller than the content below it.
 */
/**
 * Panel depth.
 *
 * `standard` suits landscape sources — the About mirror (1.2) and the Principles
 * layers (1.5) sit in it with a gentle crop. `tall` is for square sources: the six
 * product area images are 1:1, and in a standard panel object-cover was removing
 * close to half their height and cutting the subject out of frame.
 */
const HEIGHTS = {
  standard: "h-[240px] sm:h-[300px] lg:h-[360px]",
  tall: "h-[340px] sm:h-[440px] lg:h-[540px]",
} as const;

export function HeroImage({
  src,
  objectPosition = "object-center",
  size = "standard",
  className,
}: {
  src: string;
  /** Tailwind object-position class, to hold the subject as the panel crops. */
  objectPosition?: string;
  size?: keyof typeof HEIGHTS;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden lg:-mr-14",
        HEIGHTS[size],
        className,
      )}
    >
      <Image
        src={src}
        alt=""
        fill
        priority
        sizes="(min-width: 1024px) 46vw, 100vw"
        className={cn("object-cover", objectPosition)}
      />

      {/* Melt the left edge into the headline column. */}
      <div
        aria-hidden="true"
        className="from-bg absolute inset-0 bg-linear-to-r via-transparent to-transparent to-45%"
      />
      {/* Settle it into the page rather than cutting it off. */}
      <div
        aria-hidden="true"
        className="from-bg absolute inset-x-0 bottom-0 h-28 bg-linear-to-t to-transparent"
      />
      <div
        aria-hidden="true"
        className="from-bg absolute inset-x-0 top-0 h-20 bg-linear-to-b to-transparent"
      />
    </div>
  );
}
