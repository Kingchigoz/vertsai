import Image from "next/image";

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

export type LogoVariant = keyof typeof MARKS;

export function Logo({
  variant = "horizontal",
  className,
  priority = false,
}: {
  variant?: LogoVariant;
  className?: string;
  priority?: boolean;
}) {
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
