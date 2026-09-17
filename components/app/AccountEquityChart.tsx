import { equityPath, type EquityCurve } from "@/lib/trading/account-equity";

/**
 * The account's realised value, drawn edge to edge.
 *
 * ─── Why this is an SVG and not a chart library ────────────────────────────────────
 *
 * There is one series and no axes. A library would ship a grid, a legend, a tooltip engine
 * and a theme to fight, to draw a line this module can place itself — and the placement is
 * arithmetic about money, which belongs somewhere a test can reach without a browser. The
 * path comes from lib/trading/account-equity; this only paints it.
 *
 * ─── Stretching the line, and not the marker ───────────────────────────────────────
 *
 * The curve fills its box on both axes, because a chart that keeps its own aspect inside a
 * wide panel letterboxes itself and stops being the panel's floor. Stretching a path is
 * harmless — its shape is the data and the data has no units — but it would turn a circle
 * into an oval, so the marker is not in the SVG at all. It is placed over it at the same
 * proportional position, where it stays round at every width.
 *
 * The stroke is told not to scale for the same reason: a line that thickened on a wide
 * screen would make the same history look heavier there than on a laptop.
 *
 * ─── Restraint ────────────────────────────────────────────────────────────────────
 *
 * No axes, no gridlines, no tooltip. Simple's chart shows the shape at a glance and the
 * figures that matter are stated over it, large enough to read. The deeper reading —
 * scales, rule lines, hover — is what Pro is for.
 */
const WIDTH = 600;
const HEIGHT = 170;

/**
 * The band the line is drawn in, as a share of the frame.
 *
 * Measured off the approved design, where the curve occupies the middle 71% of the card and
 * touches neither its ceiling nor its floor. Both ends matter and for different reasons:
 * without headroom the highest day sits on the top edge and the marker on the last point is
 * sliced by the card's rim — on every account whose best day is its latest, which is to say
 * on exactly the accounts a trader is most pleased to open. Without the floor inset the
 * lowest day rests on the bottom border and the curve reads as standing on the panel rather
 * than floating in it.
 *
 * The fill is not inset. It still closes on the frame's floor, so the colour runs out into
 * the card instead of stopping at a second edge beneath the line.
 */
const INSET_TOP = Math.round(HEIGHT * 0.15);
const INSET_BOTTOM = Math.round(HEIGHT * 0.14);

/**
 * Above this many days the marks stop being marks.
 *
 * A dot per trading day is what tells a trader the line is days and not a projection. Past
 * a few dozen they touch, and the line simply looks thicker and rougher — the opposite of
 * what they were for. A long range is read for its shape anyway, so beyond this it is drawn
 * as a line and nothing else.
 */
const MOST_DOTS = 45;

export function AccountEquityChart({ curve }: { curve: EquityCurve }) {
  const shape = equityPath(curve, WIDTH, HEIGHT, { top: INSET_TOP, bottom: INSET_BOTTOM });
  if (!shape) return null;

  const gradient = `equity-fill-${curve.basis}`;

  return (
    <div className="relative h-full w-full">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="h-full w-full"
        role="img"
        aria-label={`Realised ${curve.basis === "balance" ? "balance" : "profit and loss"} across ${curve.points.length} trading ${curve.points.length === 1 ? "day" : "days"}`}
      >
        <defs>
          {/*
           * The three stops are measured off the approved design rather than picked: strong
           * enough at the curve to read as a body of colour, and gone well before the card's
           * floor so the fill never draws a second edge across the bottom of the panel.
           */}
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.40" />
            <stop offset="45%" stopColor="var(--color-accent)" stopOpacity="0.19" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.03" />
          </linearGradient>
        </defs>

        <path d={shape.area} fill={`url(#${gradient})`} />
        <path
          d={shape.line}
          fill="none"
          stroke="var(--color-accent-light)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        {/*
         * One mark per trading day.
         *
         * They are what keeps the curve from reading as a smooth trend: a trader can see
         * that the line is eleven days and not a projection, and where a single day moved
         * it.
         *
         * Drawn as round stroke caps on zero-length segments rather than as circles. The
         * frame is stretched, so a circle would come out an oval at every width except one
         * — but a cap is drawn after the transform, in device space, and so stays round.
         * The same reason the line's own width does not scale, applied to a dot.
         */}
        {shape.dots.length <= MOST_DOTS ? (
          <path
            d={shape.dots.map((dot) => `M${dot.x.toFixed(2)},${dot.y.toFixed(2)}l0,0`).join("")}
            fill="none"
            stroke="var(--color-accent-light)"
            strokeWidth="4.5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}

      </svg>

      {/*
       * Where the account stands now — over the curve, so it cannot be stretched.
       *
       * A pale core inside a solid ring, not a teal dot. Against a fill of the same hue a
       * teal dot dissolves into its own curve; the light centre is the only part of this
       * page that is brighter than the text, which is what makes the eye end there.
       */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute"
        /*
         * Held inside the frame. The last point sits on the right edge by definition, so
         * centring the marker on it puts half of it outside the frame. The frame itself now
         * stops short of the card's rim, which is most of the fix; this is the rest of it,
         * and what keeps a single-day curve from hanging off the end.
         */
        style={{
          left: `min(${((shape.last.x / WIDTH) * 100).toFixed(2)}%, calc(100% - 11px))`,
          top: `${((shape.last.y / HEIGHT) * 100).toFixed(2)}%`,
          transform: "translate(-50%, -50%)",
        }}
      >
        <span className="bg-accent flex size-4 items-center justify-center rounded-full">
          <span className="block size-2 rounded-full bg-[#dceaf0]" />
        </span>
      </span>
    </div>
  );
}
