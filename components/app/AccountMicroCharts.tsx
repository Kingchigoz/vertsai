import { cn } from "@/lib/cn";

/**
 * The small drawings inside Pro's metric cards.
 *
 * ─── Why they are hand-drawn ──────────────────────────────────────────────────────
 *
 * Each is one series with no axis, no legend and no interaction, at about an inch across.
 * A charting library would ship a grid, a tooltip engine and a theme to argue with in order
 * to draw eight rectangles. These take the numbers already derived upstream and paint them,
 * which is also what lets them inherit the page's colours without being told any.
 *
 * ─── What they are allowed to say ─────────────────────────────────────────────────
 *
 * Nothing on its own. Every one of them sits beside the figure it belongs to and shows that
 * figure's shape — the sparkline is the net P&L already printed above it, the ring is the
 * win rate already printed beside it. None of them introduces a number, so none of them can
 * disagree with one. Where there is nothing to draw they render nothing rather than a flat
 * line, because a flat line is a claim that the account was flat.
 */

/* ── a running result, drawn as a shape ────────────────────────────────────────── */

export function Sparkline({
  series,
  tone,
  className,
}: {
  series: readonly number[];
  tone: "gain" | "loss" | "plain";
  className?: string;
}) {
  if (series.length < 2) return null;

  const width = 120;
  const height = 34;
  const low = Math.min(...series);
  const high = Math.max(...series);
  const span = high - low;

  const points = series.map((value, index) => {
    const x = (index / (series.length - 1)) * width;
    /* A flat run has no span to divide by; it is drawn down the middle. */
    const y = span === 0 ? height / 2 : height - ((value - low) / span) * (height - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn("h-7 w-14", className)}
      aria-hidden="true"
    >
      <path
        d={`M${points.join(" L")}`}
        fill="none"
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        className={cn(
          tone === "gain" && "stroke-accent",
          tone === "loss" && "stroke-error",
          tone === "plain" && "stroke-muted",
        )}
      />
    </svg>
  );
}

/* ── a count per period, drawn as columns ──────────────────────────────────────── */

export function MiniColumns({
  values,
  tone = "accent",
  className,
}: {
  values: readonly number[];
  tone?: "accent" | "muted";
  className?: string;
}) {
  if (values.length === 0) return null;
  const tallest = Math.max(...values, 1);

  return (
    <span className={cn("flex h-7 w-14 items-end gap-[2px]", className)} aria-hidden="true">
      {values.map((value, index) => (
        <span
          key={index}
          className={cn(
            "flex-1 rounded-[1px]",
            tone === "accent" ? "bg-accent" : "bg-muted",
            /* A period with nothing in it keeps its place but is drawn as absent. */
            value === 0 && "opacity-25",
          )}
          style={{ height: `${Math.max((value / tallest) * 100, 6)}%` }}
        />
      ))}
    </span>
  );
}

/* ── a share, drawn as a ring ──────────────────────────────────────────────────── */

export function Ring({
  share,
  size = 44,
  thickness = 6,
  className,
}: {
  /** 0–1, or null where the share is not knowable. */
  share: number | null;
  size?: number;
  thickness?: number;
  className?: string;
}) {
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className={cn("shrink-0", className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={thickness}
        className="stroke-line-strong"
      />
      {/*
       * Started at twelve o'clock rather than at three, because a ring read as a proportion
       * is read clockwise from the top. An unknowable share draws only the track — an empty
       * ring would say nought.
       */}
      {share === null ? null : (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          className="stroke-accent"
          strokeDasharray={`${(circumference * share).toFixed(2)} ${circumference.toFixed(2)}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </svg>
  );
}

/* ── a split, drawn as a donut with its count inside ───────────────────────────── */

export function Donut({
  segments,
  centre,
  caption,
  size = 112,
  thickness = 17,
}: {
  /** Each slice's share of the whole, 0–1, summing to at most 1. */
  segments: readonly { share: number; tone: "accent" | "error" | "muted" }[];
  centre: string;
  caption: string;
  size?: number;
  thickness?: number;
}) {
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;

  /*
   * Each slice starts where the last one ended, computed up front rather than accumulated
   * while rendering — a running total mutated inside a map is a render that depends on the
   * order React happens to call it in.
   */
  const starts = segments.reduce<number[]>(
    (offsets, segment, index) => [...offsets, (offsets[index - 1] ?? 0) + (segments[index - 1]?.share ?? 0)],
    [],
  );

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={thickness}
          className="stroke-line-strong"
        />
        {segments.map((segment, index) => {
          const dash = circumference * segment.share;
          const offset = -circumference * (starts[index] ?? 0);
          return (
            <circle
              key={index}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              strokeWidth={thickness}
              strokeDasharray={`${dash.toFixed(2)} ${circumference.toFixed(2)}`}
              strokeDashoffset={offset.toFixed(2)}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              className={cn(
                segment.tone === "accent" && "stroke-accent",
                segment.tone === "error" && "stroke-error",
                segment.tone === "muted" && "stroke-line-strong",
              )}
            />
          );
        })}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[1.125rem] leading-none font-semibold tabular-nums">{centre}</span>
        <span className="text-muted mt-1 text-[0.75rem] leading-none">{caption}</span>
      </div>
    </div>
  );
}
