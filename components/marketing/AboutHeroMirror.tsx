import Image from "next/image";

/**
 * The About hero image: a mirrored monolith on a dark peak, reflecting clear ranges
 * out of a storm-dark landscape. The page is called "Trading is a mirror" and the
 * picture is one, so it needs placing rather than treating.
 *
 * Blended, not framed — no border, no rounded corner, no card. The left edge melts
 * into the text column and the bottom settles into the page, the same way the
 * homepage hero dissolves into its ground.
 *
 * Fixed heights rather than an aspect ratio: tied to the column width it grew to
 * ~583px on a wide screen and made the hero taller than the content below it.
 */
export function AboutHeroMirror() {
  return (
    <div className="relative h-[280px] w-full overflow-hidden sm:h-[360px] lg:-mr-14 lg:h-[440px]">
      <Image
        src="/brand/about-mirror.png"
        alt=""
        fill
        priority
        sizes="(min-width: 1024px) 46vw, 100vw"
        className="object-cover object-center"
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
