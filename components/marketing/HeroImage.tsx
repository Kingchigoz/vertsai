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
export function HeroImage({
  src,
  objectPosition = "object-center",
  className,
}: {
  src: string;
  /** Tailwind object-position class, to hold the subject as the panel crops. */
  objectPosition?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative h-[280px] w-full overflow-hidden sm:h-[360px] lg:-mr-14 lg:h-[440px]",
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
