/**
 * The hero backdrop: the product's entire thesis, drawn once, moving.
 *
 * A dashed straight line is the plan a trader writes while calm. The emerald curve is
 * what they actually did. The shaded region between them is the only thing Vertsai
 * really sells, so it is the one thing on this page that is allowed to move — the
 * curve traces itself on load, and the widest point of divergence keeps pulsing.
 *
 * Because the plan runs dead straight from the curve's first point to its last, the
 * area path is simply the curve closed with Z: the closing chord IS the plan line, so
 * the fill can never drift out of register with it at any viewport width.
 *
 * Pure SVG and CSS — no canvas, no animation library, no client component.
 */

/*
 * Geometry note. The SVG is drawn at 1440x900 and slices to fill, so at a phone's
 * aspect ratio only the middle ~450 units of width survive the crop, and on an
 * ultra-wide only the middle ~440 units of height. The composition is therefore built
 * around the centre of the viewBox rather than around a comfortable spot on a laptop:
 * the widest divergence sits at x=720, dead centre, so the one thing worth seeing
 * survives every crop. It previously sat at x=404 and was invisible on a phone.
 *
 * Every segment after the first uses S, which reflects the preceding control point, so
 * the curve is C1-continuous by construction — no kink can appear at a joint.
 */

/** The actual path. Starts and ends on the plan; drifts badly below it in between. */
const ACTUAL =
  "M0 500 C 180 464 300 552 440 568 S 620 588 720 588 S 1000 492 1120 438 S 1340 382 1440 370";

/** The plan: the straight chord between the curve's endpoints. */
const PLAN = "M0 500 L1440 370";

/** Widest divergence, at the horizontal centre. Plan y at x=720 is 500 - 130/2 = 435. */
const GAP = { x: 720, plan: 435, actual: 588 };

export function HeroField() {
  return (
    <svg
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
    >
      <defs>
        <linearGradient id="hf-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.24" />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hf-line" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--color-accent-deep)" />
          <stop offset="55%" stopColor="var(--color-accent)" />
          <stop offset="100%" stopColor="var(--color-accent-light)" />
        </linearGradient>
      </defs>

      <g className="animate-drift">
        {/* Measurement grid, at the threshold of visibility. */}
        <g stroke="var(--color-line)" strokeWidth="1" vectorEffect="non-scaling-stroke">
          {[180, 360, 540, 720, 900, 1080, 1260].map((x) => (
            <line key={x} x1={x} y1="0" x2={x} y2="900" opacity="0.5" />
          ))}
          {[240, 400, 560, 720].map((y) => (
            <line key={y} x1="0" y1={y} x2="1440" y2={y} opacity="0.5" />
          ))}
        </g>

        {/* The distance between intent and execution. */}
        <path d={`${ACTUAL} Z`} fill="url(#hf-area)" className="animate-reveal" />

        <path
          d={PLAN}
          fill="none"
          stroke="var(--color-line-strong)"
          strokeWidth="1.5"
          strokeDasharray="7 9"
          vectorEffect="non-scaling-stroke"
        />

        <path
          d={ACTUAL}
          pathLength={1}
          fill="none"
          stroke="url(#hf-line)"
          strokeWidth="2.5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className="animate-trace [stroke-dasharray:1]"
        />

        {/* The widest gap, called out and kept alive. */}
        <g className="animate-reveal">
          <line
            x1={GAP.x}
            y1={GAP.plan}
            x2={GAP.x}
            y2={GAP.actual}
            stroke="var(--color-accent)"
            strokeWidth="1.5"
            strokeDasharray="3 5"
            opacity="0.8"
            vectorEffect="non-scaling-stroke"
          />
          <circle
            cx={GAP.x}
            cy={GAP.actual}
            r="14"
            fill="var(--color-accent)"
            opacity="0.25"
            className="animate-halo origin-center"
            style={{ transformBox: "fill-box" }}
          />
          <circle cx={GAP.x} cy={GAP.actual} r="4.5" fill="var(--color-accent)" />
          <circle
            cx={GAP.x}
            cy={GAP.plan}
            r="3"
            fill="var(--color-hero-ground)"
            stroke="var(--color-line-strong)"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </g>
    </svg>
  );
}
