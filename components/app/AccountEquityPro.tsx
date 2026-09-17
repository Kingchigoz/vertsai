import { cn } from "@/lib/cn";
import { formatCapital } from "@/lib/trading/money";
import type { EquityCurve } from "@/lib/trading/account-equity";
import { niceScale, type RuleLevel } from "@/lib/trading/account-analytics";

/**
 * Pro's equity chart: the same curve Simple draws, read against the firm's rules.
 *
 * ─── What Pro adds, and why ───────────────────────────────────────────────────────
 *
 * Simple's chart answers "which way is this going" at a glance and deliberately has no
 * scale. This one answers "where does it stand against what the firm demands", which cannot
 * be done without one — so it gains an axis on round figures, gridlines to read across, and
 * the rules themselves drawn as levels with the value each sits at pinned to the right edge.
 *
 * The curve is the same points from the same day rollups. Nothing here recomputes it, so
 * the two views cannot disagree about what the account is worth on any day.
 *
 * ─── Why the rule lines matter more than they look ────────────────────────────────
 *
 * A trader on an evaluation is not really watching their balance; they are watching the
 * distance between it and two lines. Drawing those lines is the whole difference between a
 * chart of an account and a chart of an evaluation, and it is why the scale is stretched to
 * include them even when they are far away: a maximum loss below the bottom of the frame
 * would be invisible, and a profit target above the top would be drawn at the ceiling and
 * read as nearly reached.
 *
 * ─── Geometry ─────────────────────────────────────────────────────────────────────
 *
 * Laid out in a fixed coordinate space and scaled by the browser, with the plot inset from
 * the frame to leave room for the axis on the left, the dates beneath, and the callouts at
 * the right. The stroke and the text are told not to scale, so the chart is the same weight
 * on a laptop as on a wide monitor.
 */
const W = 1000;
const H = 220;
const PAD = { top: 14, right: 112, bottom: 28, left: 62 };

/** The least vertical room two callouts may share before one is nudged clear. */
const CALLOUT_GAP = 38;

const PLOT = {
  x: PAD.left,
  y: PAD.top,
  width: W - PAD.left - PAD.right,
  height: H - PAD.top - PAD.bottom,
};

export function AccountEquityPro({
  curve,
  levels,
  currency,
}: {
  curve: EquityCurve;
  levels: readonly RuleLevel[];
  currency: string;
}) {
  const points = curve.points;
  if (points.length === 0) return null;

  /* The scale must hold the curve and every rule, or a rule would be drawn at the frame. */
  const scale = niceScale([
    ...points.map((point) => point.valueMinor),
    ...levels.map((level) => level.valueMinor),
  ]);
  if (!scale) return null;

  const span = scale.max - scale.min || 1;
  const yOf = (minor: number) => PLOT.y + PLOT.height - ((minor - scale.min) / span) * PLOT.height;
  const xOf = (index: number) =>
    points.length === 1 ? PLOT.x + PLOT.width : PLOT.x + (index / (points.length - 1)) * PLOT.width;

  const steps = points.map((point, index) => `${xOf(index).toFixed(1)},${yOf(point.valueMinor).toFixed(1)}`);
  const line = points.length === 1
    ? `M${PLOT.x},${yOf(points[0]!.valueMinor)} L${PLOT.x + PLOT.width},${yOf(points[0]!.valueMinor)}`
    : `M${steps.join(" L")}`;
  const area = `${line} L${(PLOT.x + PLOT.width).toFixed(1)},${PLOT.y + PLOT.height} L${PLOT.x},${PLOT.y + PLOT.height} Z`;

  const last = points[points.length - 1]!;
  const money = (minor: number) => formatCapital({ minor, currency });

  /* Enough dates to read the span without crowding the axis at any point count. */
  const tickEvery = Math.max(1, Math.ceil(points.length / 7));
  const denseTicks = points.length > 10;
  const dateTicks = points
    .map((point, index) => ({ point, index }))
    .filter(({ index }) => index % tickEvery === 0 || index === points.length - 1);

  /*
   * Every figure pinned to the right edge, on its own line.
   *
   * The account's own value is filled; the rules are outlined in their colour. They are
   * HTML over the frame rather than text inside it, because the frame is stretched to its
   * box and text inside it would be stretched too — and a squashed number on a chart of
   * money is worse than no number. Positioned as a share of the same coordinate space, so
   * each one stays on its line at every width.
   */
  const callouts = nudgeApart([
    {
      key: "now",
      label: curve.basis === "balance" ? "Balance" : "Net P&L",
      value: money(last.valueMinor),
      y: yOf(last.valueMinor),
      tone: "accent" as const,
      filled: true,
    },
    ...levels.map((level) => ({
      key: level.key,
      label: level.label,
      value: money(level.valueMinor),
      y: yOf(level.valueMinor),
      tone: level.tone,
      filled: false,
    })),
  ]);

  return (
    <figure className="relative m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-[clamp(10rem,15vw,12.25rem)] w-full"
        role="img"
        aria-label={`${curve.basis === "balance" ? "Balance" : "Cumulative profit and loss"} across ${points.length} trading ${points.length === 1 ? "day" : "days"}`}
      >
        <defs>
          <linearGradient id="pro-equity-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.34" />
            <stop offset="55%" stopColor="var(--color-accent)" stopOpacity="0.12" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.02" />
          </linearGradient>
          <clipPath id="pro-equity-plot">
            <rect x={PLOT.x} y={PLOT.y} width={PLOT.width} height={PLOT.height} />
          </clipPath>
        </defs>

        {/*
         * ── the grid ───────────────────────────────────────────────────────
         *
         * Ruled both ways and framed on all four sides. Pro's chart is read across to a
         * figure and down to a date, and a line with nothing behind it can only be read for
         * its shape — which is what Simple's chart is for. The frame is what turns a drawing
         * into something you can take a measurement off.
         */}
        {scale.ticks.map((tick) => (
          <line
            key={tick}
            x1={PLOT.x}
            x2={PLOT.x + PLOT.width}
            y1={yOf(tick)}
            y2={yOf(tick)}
            className="stroke-line-strong opacity-50"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}

        {dateTicks.map(({ point, index }) => (
          <line
            key={`v-${point.tradingDay}`}
            x1={xOf(index)}
            x2={xOf(index)}
            y1={PLOT.y}
            y2={PLOT.y + PLOT.height}
            className="stroke-line-strong opacity-35"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}

        <rect
          x={PLOT.x}
          y={PLOT.y}
          width={PLOT.width}
          height={PLOT.height}
          fill="none"
          className="stroke-muted opacity-40"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />

        {/* ── the firm's rules ──────────────────────────────────────────────── */}
        {levels.map((level) => (
          <line
            key={level.key}
            x1={PLOT.x}
            x2={PLOT.x + PLOT.width}
            y1={yOf(level.valueMinor)}
            y2={yOf(level.valueMinor)}
            strokeWidth="1.5"
            strokeDasharray="7 6"
            vectorEffect="non-scaling-stroke"
            className={cn(
              level.tone === "accent" && "stroke-accent",
              level.tone === "caution" && "stroke-caution",
              level.tone === "error" && "stroke-error",
            )}
          />
        ))}

        {/* A mark where each rule reaches the frame, tying it to the badge beside it. */}
        {levels.map((level) => (
          <path
            key={`cap-${level.key}`}
            d={`M${PLOT.x + PLOT.width},${yOf(level.valueMinor).toFixed(1)}l0,0`}
            fill="none"
            strokeWidth="7"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            className={cn(
              level.tone === "accent" && "stroke-accent",
              level.tone === "caution" && "stroke-caution",
              level.tone === "error" && "stroke-error",
            )}
          />
        ))}

        {/* ── the account itself ────────────────────────────────────────────── */}
        <g clipPath="url(#pro-equity-plot)">
          <path d={area} fill="url(#pro-equity-fill)" />
          <path
            d={line}
            fill="none"
            stroke="var(--color-accent-light)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {points.length <= 60 ? (
            <path
              d={points.map((point, index) => `M${xOf(index).toFixed(1)},${yOf(point.valueMinor).toFixed(1)}l0,0`).join("")}
              fill="none"
              stroke="var(--color-accent-light)"
              strokeWidth="4"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}

          {/* Where the account stands now — a ring, so it reads as the end and not a day. */}
          <path
            d={`M${xOf(points.length - 1).toFixed(1)},${yOf(last.valueMinor).toFixed(1)}l0,0`}
            fill="none"
            stroke="var(--color-bg)"
            strokeWidth="11"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={`M${xOf(points.length - 1).toFixed(1)},${yOf(last.valueMinor).toFixed(1)}l0,0`}
            fill="none"
            stroke="var(--color-accent-light)"
            strokeWidth="8"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </svg>

      {/* ── the axis figures, in the page's own type ──────────────────────── */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {scale.ticks.map((tick) => (
          <span
            key={tick}
            className="text-faint absolute text-[11px] tabular-nums"
            style={{
              left: 0,
              width: `${(PAD.left / W) * 100}%`,
              top: `${(yOf(tick) / H) * 100}%`,
              transform: "translateY(-50%)",
              textAlign: "right",
              paddingRight: "0.75rem",
            }}
          >
            {money(tick)}
          </span>
        ))}

        {dateTicks.map(({ point, index }) => (
          <span
            key={point.tradingDay}
            className={cn(
              "text-faint absolute text-[11px]",
              /* Every other date disappears where they would otherwise touch. */
              denseTicks && index % 2 === 1 && index !== points.length - 1 && "hidden lg:inline",
            )}
            style={{
              left: `${(xOf(index) / W) * 100}%`,
              top: `${((PLOT.y + PLOT.height + 10) / H) * 100}%`,
              transform:
                index === 0 ? "none" : index === points.length - 1 ? "translateX(-100%)" : "translateX(-50%)",
            }}
          >
            {shortDay(point.tradingDay)}
          </span>
        ))}

        {/*
         * Below a laptop the badges are dropped rather than shrunk.
         *
         * They need about a hundred pixels each and there is not a hundred pixels to give on
         * a phone, where they would wrap onto each other and cover the curve they annotate.
         * Nothing is lost: the axis still carries the figures and the key still names the
         * lines, so the chart reads the same way with less furniture.
         */}
        {callouts.map((callout) => (
          <span
            key={callout.key}
            className={cn(
              "absolute hidden rounded-md border px-2.5 py-1 leading-tight whitespace-nowrap tabular-nums md:block",
              callout.filled
                ? "bg-accent border-accent text-bg text-small font-bold"
                : "bg-surface-raised text-[12px] font-semibold text-text",
              !callout.filled && callout.tone === "accent" && "border-accent/70",
              !callout.filled && callout.tone === "caution" && "border-caution/70",
              !callout.filled && callout.tone === "error" && "border-error/70",
            )}
            style={{
              right: 0,
              top: `${(callout.y / H) * 100}%`,
              transform: "translateY(-50%)",
              maxWidth: `${(PAD.right / W) * 100}%`,
            }}
          >
            {callout.filled ? null : (
              <span
                className={cn(
                  "block text-[10px] font-normal",
                  callout.tone === "accent" && "text-accent",
                  callout.tone === "caution" && "text-caution",
                  callout.tone === "error" && "text-error",
                )}
              >
                {callout.label}
              </span>
            )}
            {callout.value}
          </span>
        ))}
      </div>

      <figcaption className="sr-only">
        {curve.basis === "balance" ? "Balance" : "Cumulative profit and loss"} against this
        account&rsquo;s rules.
      </figcaption>
    </figure>
  );
}

/**
 * Keeps the badges legible when the lines they belong to are close together.
 *
 * A maximum loss and a daily loss limit can sit a few hundred pounds apart on an account
 * the size of a house deposit, which on a chart is a few pixels — and two badges on top of
 * each other are worth less than one. The balance is placed first and never moved, because
 * it is the figure being read; the rules are pushed down in order until each has room. Only
 * the badge moves. The line it names stays exactly where the money is.
 */
function nudgeApart<T extends { y: number }>(callouts: T[]): T[] {
  const ordered = [...callouts].sort((a, b) => a.y - b.y);

  /* First pass: push each one below the one above it until they stop overlapping. */
  const placed: T[] = [];
  for (const callout of ordered) {
    const above = placed[placed.length - 1];
    const lowest = above ? above.y + CALLOUT_GAP : -Infinity;
    placed.push(callout.y < lowest ? { ...callout, y: lowest } : callout);
  }

  /*
   * Second pass, and the reason there is one: rules clustered near the floor — which is
   * exactly where a maximum loss and a daily limit sit on a healthy account — get pushed
   * down and off the bottom of the frame by the first pass alone. Where that happens the
   * whole stack is lifted and then re-separated upwards, so the badges stay inside the
   * chart whichever end of it they belong to.
   */
  const top = CALLOUT_GAP / 2;
  const bottom = H - CALLOUT_GAP / 2;
  const overflow = (placed[placed.length - 1]?.y ?? 0) - bottom;
  if (overflow <= 0) return placed.map((c) => ({ ...c, y: Math.max(c.y, top) }));

  const lifted = placed.map((c) => ({ ...c, y: c.y - overflow }));
  for (let i = lifted.length - 2; i >= 0; i -= 1) {
    const below = lifted[i + 1]!;
    if (lifted[i]!.y > below.y - CALLOUT_GAP) lifted[i]!.y = below.y - CALLOUT_GAP;
  }
  return lifted.map((c) => ({ ...c, y: Math.max(c.y, top) }));
}

/** "Apr 30" — the axis wants the day, not the year it is obviously in. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDay(tradingDay: string): string {
  const [, month, day] = tradingDay.split("-");
  const name = MONTHS[Number(month) - 1];
  return name && day ? `${name} ${Number(day)}` : tradingDay;
}
