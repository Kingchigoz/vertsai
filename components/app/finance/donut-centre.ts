/*
 * The size of a Finance donut's centre figure, from the geometry of the ring it sits in.
 *
 * The figure and its caption stand in the ring's circular opening. A line of text is widest
 * at its corners, and the opening narrows away from the centre, so whether a figure fits
 * depends on its width and on how far its line sits from the middle — not on its character
 * count. This keeps every corner of the figure's line box a set distance inside the ring,
 * at the largest size up to the donut's normal one: a figure that already fits keeps its
 * size, and a longer one ($67,875.60, $1,234,567.89) steps down only as far as it must.
 *
 * Pure, so the node test runner can check it.
 */

/** Advance widths of Geist at weight 600 with tabular figures, in em, measured in Chrome. */
const ADVANCE: Record<string, number> = {
  digit: 0.61,
  "$": 0.66,
  ",": 0.23,
  ".": 0.23,
  "-": 0.4,
  "−": 0.6,
  " ": 0.25,
};
const OTHER = 0.62;

/** The figure's line height (leading-tight) and the caption's fixed line box under it. */
export const FIGURE_LEADING = 1.25;
export const CAPTION_LINE_PX = 11 * 1.65;
/** The least room left between any corner of the figure's line box and the ring. */
export const RING_CLEARANCE_PX = 2;
/** Below this a figure stops being comfortable to read; it wraps at its separators instead. */
export const MIN_FIGURE_PX = 10;

export function figureWidthEm(text: string): number {
  let em = 0;
  for (const ch of text) em += /\d/.test(ch) ? ADVANCE.digit : (ADVANCE[ch] ?? OTHER);
  return em;
}

/** The donut's normal figure size, as it has always been: a little smaller in the small donut. */
export function normalFigurePx(size: number): number {
  return size < 110 ? 13 : 16;
}

/** How far the farthest corner of the figure's line box sits from the centre, in px. */
export function cornerReach(text: string, px: number): number {
  const halfWidth = (figureWidthEm(text) * px) / 2;
  const halfBlock = (FIGURE_LEADING * px + CAPTION_LINE_PX) / 2;
  return Math.hypot(halfWidth, halfBlock);
}

/**
 * The size to set the centre figure at, and whether it must wrap. The figure keeps the
 * donut's normal size when that fits, and otherwise takes the largest half-pixel step that
 * clears the ring. Only a figure that cannot clear it even at MIN_FIGURE_PX wraps, at its
 * thousands separators, rather than shrinking past readability or running into the ring.
 */
export function donutFigure(text: string, size: number, thickness: number): { px: number; wrap: boolean } {
  const opening = size / 2 - thickness - RING_CLEARANCE_PX;
  for (let px = normalFigurePx(size); px >= MIN_FIGURE_PX; px -= 0.5) {
    if (cornerReach(text, px) <= opening) return { px, wrap: false };
  }
  return { px: MIN_FIGURE_PX, wrap: true };
}
