/**
 * The product's thesis, drawn behind the greeting.
 *
 * The same instrument as the marketing hero, rebuilt for a wide shallow band: a dashed
 * straight line is the plan written while calm, the emerald curve is what was actually
 * traded, and the shaded lens between them is what Vertsai measures. Carrying it into
 * the app is what makes signing in feel like entering the same product rather than a
 * generic dashboard behind a nice website.
 *
 * Because the plan runs dead straight between the curve's endpoints, the filled area
 * is just the curve closed with Z — the closing chord IS the plan, so the two can
 * never fall out of register at any width. Every segment after the first uses S, which
 * reflects the preceding control point, so the curve is smooth by construction.
 *
 * The widest divergence sits at the horizontal centre because the drawing slices to
 * fill: on a phone only the middle third of the width survives the crop.
 */
const ACTUAL =
  "M0 190 C 140 172 240 222 360 232 S 500 244 600 244 S 840 190 960 160 S 1120 118 1200 110";
const PLAN = "M0 190 L1200 110";
const GAP = { x: 600, plan: 150, actual: 244 };

export function AppHeroField() {
  return (
    <svg
      viewBox="0 0 1200 280"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
    >
      <defs>
        <linearGradient id="ahf-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.2" />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ahf-line" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--color-accent-deep)" />
          <stop offset="55%" stopColor="var(--color-accent)" />
          <stop offset="100%" stopColor="var(--color-accent-light)" />
        </linearGradient>
      </defs>

      <g className="animate-drift">
        <g stroke="var(--color-line)" strokeWidth="1" vectorEffect="non-scaling-stroke">
          {[150, 300, 450, 600, 750, 900, 1050].map((x) => (
            <line key={x} x1={x} y1="0" x2={x} y2="280" opacity="0.55" />
          ))}
          {[70, 140, 210].map((y) => (
            <line key={y} x1="0" y1={y} x2="1200" y2={y} opacity="0.55" />
          ))}
        </g>

        <path d={`${ACTUAL} Z`} fill="url(#ahf-area)" className="animate-reveal" />

        <path
          d={PLAN}
          fill="none"
          stroke="var(--color-line-strong)"
          strokeWidth="1.5"
          strokeDasharray="6 8"
          vectorEffect="non-scaling-stroke"
        />

        <path
          d={ACTUAL}
          pathLength={1}
          fill="none"
          stroke="url(#ahf-line)"
          strokeWidth="2"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className="animate-trace [stroke-dasharray:1]"
        />

        <g className="animate-reveal">
          <line
            x1={GAP.x}
            y1={GAP.plan}
            x2={GAP.x}
            y2={GAP.actual}
            stroke="var(--color-accent)"
            strokeWidth="1.5"
            strokeDasharray="3 5"
            opacity="0.75"
            vectorEffect="non-scaling-stroke"
          />
          <circle
            cx={GAP.x}
            cy={GAP.actual}
            r="11"
            fill="var(--color-accent)"
            opacity="0.22"
            className="animate-halo origin-center"
            style={{ transformBox: "fill-box" }}
          />
          <circle cx={GAP.x} cy={GAP.actual} r="3.5" fill="var(--color-accent)" />
        </g>
      </g>
    </svg>
  );
}
