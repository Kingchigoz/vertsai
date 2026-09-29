import { cn } from "@/lib/cn";

/**
 * The workspace a signed-in dashboard page is drawn in.
 *
 * ─── What it does ──────────────────────────────────────────────────────────────────
 *
 * It fills the width the shell gives it, as a desktop application should. Pages used to
 * cap themselves at 1,200 or 1,400px, which a laptop never reaches, so on a MacBook they
 * already filled the screen. On a large monitor the same cap left the product floating
 * in a band of empty canvas. Here the content simply grows with the window.
 *
 * Two things keep that growth from turning into stretching:
 *
 * - The outer breathing room grows with it. Up to a laptop-sized window the page adds
 *   nothing to the shell's own gutter, so a laptop renders exactly as before. From
 *   GROWTH_START the gutter widens continuously, not in one jump at a breakpoint, until it
 *   has added GUTTER_GROWTH on each side at GROWTH_END.
 * - A safety cap. Past WORKSPACE_CAP the content stops widening, so an ultrawide or a 4K
 *   screen at 100% scaling gets a centred workspace rather than rows thousands of pixels long.
 *
 * ─── Why the gutter lives here, not on the shell ───────────────────────────────────
 *
 * Several full-bleed panels (first-run screens, the Account page's ground) cancel the
 * shell's gutter with a fixed negative margin. Growing the shell's padding would open a
 * strip beside every one of them. Growing it here touches only the pages that opt in.
 *
 * ─── Tuning ────────────────────────────────────────────────────────────────────────
 *
 * The four numbers below are the whole behaviour. They are CSS pixels of the browser's
 * viewport, which is what Windows display scaling and browser zoom already account for.
 */

/** Viewport width at which the extra gutter starts to grow. Everything narrower is unchanged. */
const GROWTH_START = 1728;
/** Viewport width at which the extra gutter reaches its full size. */
const GROWTH_END = 2560;
/** Extra gutter on each side at GROWTH_END and beyond, added to the shell's own. */
const GUTTER_GROWTH = 24;
/** The widest the content itself may become. */
const WORKSPACE_CAP = 2560;

const SLOPE = GUTTER_GROWTH / (GROWTH_END - GROWTH_START);

const workspace = {
  paddingInline: `clamp(0px, (100vw - ${GROWTH_START}px) * ${SLOPE.toFixed(6)}, ${GUTTER_GROWTH}px)`,
  /* The cap is on the content, so the padding is added on top of it. */
  maxWidth: `${WORKSPACE_CAP + GUTTER_GROWTH * 2}px`,
} as const;

export function AppPage({
  className,
  children,
}: {
  /** The page's own layout: its gaps, its vertical padding, its flex or grid. */
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("mx-auto w-full", className)} style={workspace}>
      {children}
    </div>
  );
}
