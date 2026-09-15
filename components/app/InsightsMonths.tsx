import type { ActivityShape } from "@/lib/trading/insight-presentation";

/**
 * When the trading actually happened, and how much of it was reviewed.
 *
 * ─── What a trader gets from it ────────────────────────────────────────────────────
 *
 * A mature account has a question the rest of this page cannot answer: what is actually
 * inside the window I am reading? When was I trading, when did I stop reviewing, and does
 * "the most recent 400 of 1,204 trades" mean the last six months or the last three years? All
 * of that is a count of rows, and a count of rows is the one kind of time information this
 * product can draw with no evidence tier behind it — because it makes no claim about the
 * trader that would need one.
 *
 * ─── A census, and emphatically not a trend ────────────────────────────────────────
 *
 * Nothing joins two months. No line, no axis of magnitude, no average and no arrow, and
 * nothing anywhere narrates the difference between two of these columns. A month of trading
 * sits far below every floor in EVIDENCE, and a stroke drawn between two census counts would
 * be the most persuasive wrong thing Vertsai could show somebody about themselves. The
 * drawing is there so a trader can see their own record; the reading of it is theirs.
 *
 * ─── Why the scale is the tallest month ────────────────────────────────────────────
 *
 * There is no meaningful absolute against which a month of trading is tall or short — it
 * depends entirely on the trader, the market and the account. So it is explicitly relative,
 * says so in its description, and carries no axis that would imply otherwise.
 */

const W = 1200;
const H = 168;
const FLOOR = H - 22;
const ROOF = 12;

export function InsightsMonths({ shape }: { shape: ActivityShape }) {
  const slot = W / shape.periods.length;
  /* A hair of air between columns at any length, and never wider than a stout bar. */
  const bar = Math.min(slot * 0.6, 30);

  return (
    <figure className="mt-7">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-28 w-full sm:h-36"
        role="img"
        aria-label={shape.description}
      >
        <defs>
          <linearGradient id="im-reviewed" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent-light)" stopOpacity="0.9" />
            <stop offset="100%" stopColor="var(--color-accent-deep)" stopOpacity="0.6" />
          </linearGradient>
        </defs>

        {/* The measurement grid, at the threshold of visibility. */}
        <g stroke="var(--color-line)" strokeWidth="1" vectorEffect="non-scaling-stroke">
          {[0.5, 1].map((at) => {
            const y = FLOOR - (FLOOR - ROOF) * at;
            return <line key={at} x1="0" y1={y} x2={W} y2={y} opacity="0.7" />;
          })}
        </g>

        {shape.periods.map((period, index) =>
          shape.years[index] ? (
            <line
              key={`y-${period.month}`}
              x1={index * slot}
              y1={ROOF - 6}
              x2={index * slot}
              y2={FLOOR}
              stroke="var(--color-line-strong)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ) : null,
        )}

        <g className="motion-safe:animate-reveal">
          {shape.periods.map((period, index) => {
            /* Against the busiest month, and against nothing else. */
            const height = (period.trades / shape.peak) * (FLOOR - ROOF);
            const reviewed =
              period.trades === 0 ? 0 : (period.reviewed / period.trades) * height;
            const x = index * slot + (slot - bar) / 2;

            /* A month with nothing in it draws nothing and keeps its place. */
            if (period.trades === 0) return null;

            return (
              <g key={period.month}>
                <rect
                  x={x}
                  y={FLOOR - height}
                  width={bar}
                  height={height}
                  fill="var(--color-text)"
                  opacity="0.14"
                />
                {reviewed > 0 ? (
                  <rect
                    x={x}
                    y={FLOOR - reviewed}
                    width={bar}
                    height={reviewed}
                    fill="url(#im-reviewed)"
                  />
                ) : null}
              </g>
            );
          })}
        </g>

        <line
          x1="0"
          y1={FLOOR}
          x2={W}
          y2={FLOOR}
          stroke="var(--color-line-strong)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <figcaption className="text-faint mt-4 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 text-small">
        <span className="tabular-nums">{shape.from}</span>
        <span className="text-muted flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="bg-accent/75 size-2 shrink-0 rounded-sm" />
            Reviewed <span className="text-faint tabular-nums">{shape.reviewed}</span>
          </span>
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="bg-text/15 size-2 shrink-0 rounded-sm" />
            Recorded <span className="text-faint tabular-nums">{shape.trades}</span>
          </span>
        </span>
        <span className="tabular-nums">{shape.to}</span>
      </figcaption>
    </figure>
  );
}
