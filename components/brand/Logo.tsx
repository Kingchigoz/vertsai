import Image from "next/image";

import type { Theme } from "@/lib/theme";

/**
 * The official Vertsai marks, served from /public/brand.
 *
 * The SVGs are used verbatim — never redrawn in CSS, never replaced with text,
 * never altered geometrically. Next serves `.svg` sources unoptimized by default,
 * so the marks stay crisp at every size.
 */
const MARKS = {
  /** Symbol + wordmark. Headers and the app sidebar. */
  horizontal: {
    src: "/brand/vertsai-logo-horizontal-dark.svg",
    width: 920,
    height: 190,
  },
  /** The standalone V mark. Compact contexts. */
  symbol: {
    src: "/brand/vertsai-symbol.svg",
    width: 165,
    height: 150,
  },
  /** Wordmark only, for dark grounds. */
  wordmark: {
    src: "/brand/vertsai-wordmark-dark.svg",
    width: 700,
    height: 120,
  },
} as const;

/**
 * The wordmark drawn in ink rather than in silver, for a light ground.
 *
 * There is no horizontal lockup for light in the brand folder, so it is composed from the two
 * official pieces that do exist — the symbol and the ink wordmark — set beside each other at
 * the proportions the horizontal file uses: the symbol at full height, the wordmark at the
 * 0.63 it occupies there, separated by the same gap. No geometry is redrawn.
 */
const LIGHT_LOCKUP = {
  symbol: { src: "/brand/vertsai-symbol-light.svg", width: 165, height: 150 },
  wordmark: { src: "/brand/vertsai-wordmark-light.svg", width: 700, height: 120 },
} as const;

export type LogoVariant = keyof typeof MARKS;

export function Logo({
  variant = "horizontal",
  theme = "dark",
  className,
  priority = false,
}: {
  variant?: LogoVariant;
  /**
   * Which ground the mark is going on. Only the horizontal lockup changes: the silver
   * wordmark inside it is made to be read against a dark rail and all but disappears on a
   * white one, which is a legibility fault rather than a stylistic preference.
   */
  theme?: Theme | "follow";
  className?: string;
  priority?: boolean;
}) {
  /*
   * In the app, follow the page's own theme (King, 2026-10-14: in light the top logo lost its
   * letters). Both lockups are drawn and the one for the other theme is hidden by the
   * `data-theme` the app sets on <html>, so the mark is right on the first paint, right
   * after the theme changes, and in the phone bar, which is never told the theme.
   */
  if (variant === "horizontal" && theme === "follow") {
    return (
      <>
        <Logo variant="horizontal" theme="dark" className={`in-[[data-theme=light]]:hidden ${className ?? ""}`} priority={priority} />
        <span className="hidden in-[[data-theme=light]]:block">
          <Logo variant="horizontal" theme="light" className={className} priority={priority} />
        </span>
      </>
    );
  }
  if (variant === "horizontal" && theme === "light") {
    /*
     * Block-level, capped at its own content. Left to stretch it reports a footprint far
     * wider than the mark it holds, which is not what the dark lockup — a single image sized
     * to itself — does; made inline instead it picks up a text baseline and the descender
     * space under it grew the whole logo block by eight pixels, moving the navigation down.
     * A max-width does the one thing wanted without either side effect. gap-1.5 is the
     * horizontal file's own spacing at the height the rail draws this at.
     */
    return (
      <span className={`flex max-w-fit items-center gap-1.5 ${className ?? ""}`}>
        <Image
          src={LIGHT_LOCKUP.symbol.src}
          alt="Vertsai"
          width={LIGHT_LOCKUP.symbol.width}
          height={LIGHT_LOCKUP.symbol.height}
          className="h-full w-auto"
          priority={priority}
        />
        <Image
          src={LIGHT_LOCKUP.wordmark.src}
          alt=""
          width={LIGHT_LOCKUP.wordmark.width}
          height={LIGHT_LOCKUP.wordmark.height}
          className="h-[60%] w-auto"
          priority={priority}
        />
      </span>
    );
  }

  const mark = MARKS[variant];

  return (
    <Image
      src={mark.src}
      alt="Vertsai"
      width={mark.width}
      height={mark.height}
      className={className}
      priority={priority}
    />
  );
}
