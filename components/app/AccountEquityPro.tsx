import { cn } from "@/lib/cn";
import { formatCapital } from "@/lib/trading/money";
import type { EquityCurve } from "@/lib/trading/account-equity";
import { niceScale, type RuleLevel } from "@/lib/trading/account-analytics";

import { equityDateTicks } from "./equity-ticks";

/**
 * The equity chart: the account's curve, read against the firm's rules.
 *
 * ─── What it adds over a bare line, and why ───────────────────────────────────────
 *
 * An axis on round figures, gridlines to read across, and the rules drawn as levels with
 * the value each sits at pinned to the right edge. A trader on an evaluation is watching
 * the distance between the balance and two lines, so the scale is stretched to include
 * them even when they are far away: a maximum loss below the frame would be invisible, and
 * a profit target above it would be drawn at the ceiling and read as nearly reached.
 *
 * The curve is the day rollups' own points. Nothing here recomputes it.
 *
 * ─── Geometry ─────────────────────────────────────────────────────────────────────
 *
 * The plot is a box the chart fills — it stretches to whatever height its parent gives it.
 * Everything drawn inside it lives in a fixed 1000 × 220 coordinate space scaled by the
 * browser, with strokes told not to scale. Everything that must not stretch — the axis
 * figures, the dates, the callouts — is HTML placed around the plot box in real units, so
 * the margins are the same width on a laptop as on a wide monitor.
 *
 * It positions itself against its parent, which must be `relative` and have a height.
 */
const W = 1000;
const H = 220;

/** The least vertical room two callouts may share, in the same 220-high space. */
const CALLOUT_GAP = 50;

export function AccountEquityPro({
  curve,
  levels,
  currency,
  opening = null,
}: {
  curve: EquityCurve;
  levels: readonly RuleLevel[];
  currency: string;
  /**
   * Where the line starts, when the curve shown begins at the account's first trading day:
   * the opening balance (or zero for net P&L). Drawn as the line's first point so a single
   * day reads as a move from the opening, not as a flat line that was always there.
   */
  opening?: number | null;
}) {
  const points = curve.points;
  if (points.length === 0) return null;
  const shift = opening === null ? 0 : 1;
  const values = [...(opening === null ? [] : [opening]), ...points.map((point) => point.valueMinor)];

  /* The scale must hold the curve and every rule, or a rule would be drawn at the frame. */
  const scale = niceScale([
    ...values,
    ...levels.map((level) => level.valueMinor),
  ]);
  if (!scale) return null;

  const span = scale.max - scale.min || 1;
  const yOf = (minor: number) => H - ((minor - scale.min) / span) * H;
  /* Positions run across every drawn value; a real day's position is its index plus `shift`. */
  const xOf = (index: number) => (values.length === 1 ? W : (index / (values.length - 1)) * W);
  const xDay = (index: number) => xOf(index + shift);

  const steps = values.map((value, index) => `${xOf(index).toFixed(1)},${yOf(value).toFixed(1)}`);
  const line = values.length === 1
    ? `M0,${yOf(values[0]!)} L${W},${yOf(values[0]!)}`
    : `M${steps.join(" L")}`;
  const area = `${line} L${W},${H} L0,${H} Z`;

  const last = points[points.length - 1]!;
  const money = (minor: number) => formatCapital({ minor, currency });
  const lastX = xOf(values.length - 1).toFixed(1);
  const lastY = yOf(last.valueMinor).toFixed(1);

  /* Enough dates to read the span without crowding the axis at any width (see equityDateTicks). */
  /* The first day gives way to "Opened" where the two would touch at the left edge. */
  const dateTicks = equityDateTicks(points.length)
    .map((tick) => ({ ...tick, point: points[tick.index]! }))
    .filter((tick) => opening === null || tick.index > 0 || xDay(0) / W >= 0.12);

  /*
   * Every figure pinned to the right edge, on its own line. The account's own value is
   * filled; the rules are outlined in their colour.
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

  const toneStroke = (tone: RuleLevel["tone"]) =>
    cn(tone === "accent" && "stroke-accent", tone === "caution" && "stroke-caution", tone === "error" && "stroke-error");

  return (
    <figure className="absolute inset-0 m-0">
      {/* The plot box: margins for the axis, the dates and the callouts are real units. */}
      <div className="absolute top-2 right-3 bottom-7 left-[4.25rem] md:right-[7.25rem]">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
          role="img"
          aria-label={`${curve.basis === "balance" ? "Balance" : "Cumulative profit and loss"} across ${points.length} trading ${points.length === 1 ? "day" : "days"}`}
        >
          <defs>
            <linearGradient id="pro-equity-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.38" />
              <stop offset="55%" stopColor="var(--color-accent)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* Ruled across to a figure and down to a date, so the chart can be measured. */}
          {scale.ticks.map((tick) => (
            <line
              key={tick}
              x1={0}
              x2={W}
              y1={yOf(tick)}
              y2={yOf(tick)}
              className="stroke-line-strong opacity-45"
              strokeWidth="1"
              strokeDasharray="2 5"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {dateTicks.map(({ point, index }) => (
            <line
              key={`v-${point.tradingDay}`}
              x1={xDay(index)}
              x2={xDay(index)}
              y1={0}
              y2={H}
              className="stroke-line-strong opacity-20"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {/* One solid baseline to stand the chart on, instead of a box around it. */}
          <line x1={0} x2={W} y1={H} y2={H} className="stroke-line-strong" strokeWidth="1" vectorEffect="non-scaling-stroke" />

          {/* The firm's rules, each with a mark where it meets the frame. */}
          {levels.map((level) => (
            <g key={level.key}>
              <line
                x1={0}
                x2={W}
                y1={yOf(level.valueMinor)}
                y2={yOf(level.valueMinor)}
                strokeWidth="1.25"
                strokeDasharray="6 6"
                strokeOpacity="0.85"
                vectorEffect="non-scaling-stroke"
                className={toneStroke(level.tone)}
              />
              <path
                d={`M${W},${yOf(level.valueMinor).toFixed(1)}l0,0`}
                fill="none"
                strokeWidth="7"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className={toneStroke(level.tone)}
              />
            </g>
          ))}

          {/* The account itself. */}
          <path d={area} fill="url(#pro-equity-fill)" />
          <path
            d={line}
            fill="none"
            stroke="var(--color-accent-light)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {/* Each real trading day, ringed: an observation, not a bend in the line. */}
          {points.length <= 60 ? (
            <>
              <path
                d={points.map((point, index) => `M${xDay(index).toFixed(1)},${yOf(point.valueMinor).toFixed(1)}l0,0`).join("")}
                fill="none"
                stroke="var(--color-accent-light)"
                strokeWidth="7"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={points.map((point, index) => `M${xDay(index).toFixed(1)},${yOf(point.valueMinor).toFixed(1)}l0,0`).join("")}
                fill="none"
                stroke="var(--color-surface)"
                strokeWidth="3"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </>
          ) : null}

          {/* The opening: a hollow ring at the left edge, where the line sets off from. */}
          {opening !== null ? (
            <>
              <path d={`M0,${yOf(opening).toFixed(1)}l0,0`} fill="none" stroke="var(--color-line-strong)" strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              <path d={`M0,${yOf(opening).toFixed(1)}l0,0`} fill="none" stroke="var(--color-surface)" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </>
          ) : null}
          {/* Where the account stands now — a ring, so it reads as the end and not a day. */}
          {/* Where the account stands now: a soft halo, then a solid ring, so it reads as the end. */}
          <path
            d={`M${lastX},${lastY}l0,0`}
            fill="none"
            stroke="var(--color-accent)"
            strokeOpacity="0.22"
            strokeWidth="20"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={`M${lastX},${lastY}l0,0`}
            fill="none"
            stroke="var(--color-bg)"
            strokeWidth="11"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={`M${lastX},${lastY}l0,0`}
            fill="none"
            stroke="var(--color-accent-light)"
            strokeWidth="8"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* ── axis figures, dates and callouts, in the page's own type ───── */}
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          {scale.ticks.map((tick) => (
            <span
              key={tick}
              className="text-faint absolute right-full pr-3 text-[11px] leading-none whitespace-nowrap tabular-nums"
              style={{ top: `${(yOf(tick) / H) * 100}%`, transform: "translateY(-50%)" }}
            >
              {money(tick)}
            </span>
          ))}

          {opening !== null ? (
            <span className="text-faint absolute top-full left-0 mt-2.5 text-[11px] leading-none whitespace-nowrap">Opened</span>
          ) : null}
          {dateTicks.map(({ point, index, onPhone, belowLaptop }) => (
            <span
              key={point.tradingDay}
              className={cn(
                "text-faint absolute top-full mt-2.5 text-[11px] leading-none whitespace-nowrap",
                /* Dates give way where they would otherwise touch: on a phone, then below a laptop. */
                !onPhone && "max-sm:hidden",
                !belowLaptop && "max-lg:hidden",
              )}
              style={{
                left: `${(xDay(index) / W) * 100}%`,
                transform:
                  index + shift === 0 ? "none" : index === points.length - 1 ? "translateX(-100%)" : "translateX(-50%)",
              }}
            >
              {shortDay(point.tradingDay)}
            </span>
          ))}

          {/*
           * Below a laptop the badges are dropped rather than shrunk: they need about a
           * hundred pixels each, and the axis and the key still carry every figure.
           */}
          {callouts.map((callout) => (
            <span
              key={callout.key}
              className={cn(
                "absolute left-full ml-3 hidden max-w-[6.25rem] rounded-md border px-2 py-[3px] leading-tight whitespace-nowrap tabular-nums md:block",
                callout.filled
                  ? "bg-accent border-accent text-bg text-small font-bold"
                  : "bg-surface-raised text-[12px] font-semibold text-text",
                !callout.filled && callout.tone === "accent" && "border-accent/70",
                !callout.filled && callout.tone === "caution" && "border-caution/70",
                !callout.filled && callout.tone === "error" && "border-error/70",
              )}
              style={{ top: `${(callout.y / H) * 100}%`, transform: "translateY(-50%)" }}
            >
              {callout.filled ? null : (
                <span
                  className={cn(
                    "block truncate text-[10px] leading-none font-normal pb-0.5",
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
      </div>

      <figcaption className="sr-only">
        {curve.basis === "balance" ? "Balance" : "Cumulative profit and loss"} against this
        account&apos;s rules.
      </figcaption>
    </figure>
  );
}

/**
 * Keeps the badges legible when the lines they belong to are close together.
 *
 * The balance is placed first and never moved, because it is the figure being read; the
 * rules are pushed down in order until each has room, and lifted back if that pushes the
 * stack off the floor. Only the badge moves. The line it names stays where the money is.
 */
function nudgeApart<T extends { y: number }>(callouts: T[]): T[] {
  const ordered = [...callouts].sort((a, b) => a.y - b.y);

  const placed: T[] = [];
  for (const callout of ordered) {
    const above = placed[placed.length - 1];
    const lowest = above ? above.y + CALLOUT_GAP : -Infinity;
    placed.push(callout.y < lowest ? { ...callout, y: lowest } : callout);
  }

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
