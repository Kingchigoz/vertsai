import { cn } from "@/lib/cn";
import { formatCapital, formatPnl, money } from "@/lib/trading/money";
import { dayLabel } from "@/lib/insights/detectors/shared";
import type { InsightVisual } from "@/lib/insights/types";
import type { InsightView, MoneyTone } from "@/lib/insights/view";

/**
 * The pictures a finding is drawn as. Each one shows the finding itself, from figures Vertsai
 * computed, never a decoration: a shift is the curve bending, a comparison is two bars from one
 * zero, a run is the days in a row, a concentration is two bars taller than the rest.
 *
 * Drawn in the account equity chart's language (components/app/AccountEquityPro): the accent
 * line over a fading accent fill, hairline references, strokes that keep their width at any size.
 * The lead's curve traces in once (the existing `trace` keyframe); nothing moves with reduced motion.
 */

/*
 * Money's sign, in the colours Calendar and Finance give it: a gain in the emerald (in daylight
 * the deep emerald a third of the way to ink, so small figures reach 4.5:1), a loss in the error
 * red that globals.css reserves for exactly this. On the money value only: never on a card, a
 * chip or a label, so an opportunity is still presented calmly. Set once on the screen's root.
 */
export const MONEY_TONES =
  "[--insights-gain:var(--color-accent)] [[data-theme=light]_&]:[--insights-gain:color-mix(in_oklab,var(--color-accent-deep)_65%,var(--color-text))]";

export const toneClass = (tone: MoneyTone | undefined) => (tone === "gain" ? "text-(--insights-gain)" : tone === "loss" ? "text-error" : null);

/* Positions are rounded: the server and the browser print long decimals differently, and a style that differs breaks hydration. */
const pct = (value: number) => `${value.toFixed(2)}%`;

const fmt = (minor: number, currency: string | null) => (currency ? formatPnl(money(Math.round(minor), currency)) : String(minor));

/** A scale's end, in whole units: what a point that far out stands for, without cents of false precision. */
const scaleValue = (value: number, unit: "money" | "count", currency: string | null) => {
  const sign = value < 0 ? "-" : value > 0 ? "+" : "";
  if (unit === "money" && currency) return `${sign}${formatCapital(money(Math.round(Math.abs(value) / 100) * 100, currency))}`;
  return `${sign}${Math.abs(Math.round(value))}`;
};

/* ─────────────────────────────────────────────────────────────────── curve ───── */

export function CurveChart({ visual, label, currency, animate = false, tall = false }: { visual: Extract<InsightVisual, { kind: "curve" }>; label: string; currency: string | null; animate?: boolean; tall?: boolean }) {
  const { points, split } = visual;
  if (points.length < 2) return null;
  const W = 600;
  const H = 160;
  const pad = 10;
  const lo = Math.min(0, ...points);
  const hi = Math.max(0, ...points);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => pad + (1 - (v - lo) / span) * (H - pad * 2);
  const path = (from: number, to: number) => points.slice(from, to + 1).map((v, i) => `${i ? "L" : "M"}${x(from + i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const at = Math.max(1, Math.min(points.length - 1, split));
  const recent = path(at - 1, points.length - 1);
  /* The fill hangs from the line and fades toward the floor, whichever side of zero the line is on. */
  const area = `${recent}L${W},${H}L${x(at - 1).toFixed(1)},${H}Z`;
  const end = points.at(-1)!;
  const splitPct = (x(at - 1) / W) * 100;
  const caption = visual.unit === "money" ? "Cumulative result, trade by trade" : "Wins minus losses, trade by trade";

  return (
    <figure className="relative m-0" role="img" aria-label={`${caption}, ${label.toLowerCase()} highlighted, ending ${end < 0 ? "below" : end > 0 ? "above" : "at"} zero`}>
      <div className={cn("relative", tall ? "h-48 2xl:h-72" : "h-40")}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="insight-curve-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.28" />
              <stop offset="70%" stopColor="var(--color-accent)" stopOpacity="0.04" />
              <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeWidth="1" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
          {/* The window the finding is about, lit faintly: the eye goes to the recent stretch, not the history before it. */}
          <rect x={x(at - 1)} y={0} width={W - x(at - 1)} height={H} fill="var(--color-accent)" fillOpacity="0.05" />
          <line x1={x(at - 1)} x2={x(at - 1)} y1={0} y2={H} stroke="var(--color-line-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path d={path(0, at - 1)} fill="none" stroke="var(--color-muted)" strokeOpacity="0.7" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {/*
           * The recent stretch draws in from the divider, once: a clip that opens left to right, not a
           * dash. Dashes are measured on screen under non-scaling strokes, so a normalised dash would
           * stop short of the line's end on a stretched chart.
           */}
          <g className={cn(animate && "transition-[clip-path] duration-[800ms] ease-out [clip-path:inset(0_0_0_0)] motion-safe:starting:[clip-path:inset(0_100%_0_0)]")}>
            <path d={area} fill="url(#insight-curve-fill)" />
            <path d={recent} fill="none" stroke="var(--color-accent)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
        {/* The end of the line, as a lit point: where the trader is now. Drawn in HTML so it stays round. */}
        <span
          aria-hidden="true"
          className={cn(
            "bg-accent absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full",
            "ring-surface ring-2",
            animate && "transition-opacity delay-[650ms] duration-300 motion-safe:starting:opacity-0",
          )}
          style={{ left: "100%", top: pct((y(end) / H) * 100) }}
        />
        {/* The zero the dashed line stands for, inside the plot so it reads as a reference and not a rule. */}
        <span className="text-faint absolute left-0 -translate-y-full pb-0.5 text-[0.75rem] tabular-nums" style={{ top: pct((y(0) / H) * 100) }}>
          0
        </span>
        {/* How far the line goes: its lowest and highest points, so the shape has a size. */}
        {lo < 0 && (y(lo) - y(0)) / H > 0.14 ? (
          <span className="text-faint absolute bottom-0 left-0 text-[0.75rem] tabular-nums">{scaleValue(lo, visual.unit, currency)}</span>
        ) : null}
        {hi > 0 && (y(0) - y(hi)) / H > 0.14 ? <span className="text-faint absolute top-0 left-0 text-[0.75rem] tabular-nums">{scaleValue(hi, visual.unit, currency)}</span> : null}
        {/* Set on the divider's near side: the recent stretch is the short one, so its own side has no room for words. */}
        <span className="text-faint absolute -top-1 -translate-x-full text-[0.75rem] font-medium whitespace-nowrap" style={{ left: `calc(${pct(splitPct)} - 8px)` }}>
          {label}
        </span>
      </div>
      <figcaption aria-hidden="true" className="text-faint mt-2 text-[0.75rem]">
        {caption}
      </figcaption>
    </figure>
  );
}

/* ─────────────────────────────────────────────────────────────── comparison ───── */

/**
 * Two groups on one scale. Money is drawn from a shared zero (losses to the left, results to
 * the right); a win rate is drawn from nothing, with the even-odds mark at half. No grey tracks:
 * the axis is the only reference a bar needs.
 */
export function CompareBars({ insight, variant = "full" }: { insight: InsightView; variant?: "full" | "bare" | "compact" }) {
  const bars = insight.bars;
  const compare = insight.compare;
  if (!bars || !compare) return null;
  const rows = [
    { label: compare.subject.label, value: bars.subject, shown: compare.subject.value, subject: true },
    { label: compare.baseline.label, value: bars.baseline, shown: compare.baseline.value, subject: false },
  ];
  const money = bars.unit === "money";
  const max = money ? Math.max(1, ...rows.map((r) => Math.abs(r.value))) : 1;
  const labelled = variant === "full";
  const tone = (subject: boolean) => (subject ? (insight.polarity === "strength" ? "bg-accent" : "bg-text/75") : "bg-muted/40");

  return (
    <div aria-hidden={labelled ? undefined : "true"}>
      <div className={cn("grid", variant === "compact" ? "w-32 gap-1.5" : "gap-3.5")}>
        {rows.map((row) => {
          const share = money ? (Math.abs(row.value) / max) * 50 : Math.max(0, Math.min(1, row.value)) * 100;
          return (
            <div
              key={row.label}
              className={cn("grid items-center", labelled && "grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_4.5rem]")}
            >
              {labelled ? <span className="text-muted truncate text-[0.75rem]">{row.label}</span> : null}
              <span className={cn("relative block", variant === "compact" ? "h-1.5" : "h-2", labelled && "col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto")}>
                {/* Money is drawn from a shared zero at the centre; a win rate from nothing, so it needs no mark. */}
                {money ? <span aria-hidden="true" className="bg-line-strong absolute -inset-y-1 left-1/2 w-px" /> : null}
                <span
                  className={cn("absolute inset-y-0 rounded-full", tone(row.subject))}
                  style={money ? (row.value >= 0 ? { left: "50%", width: pct(share) } : { right: "50%", width: pct(share) }) : { left: 0, width: pct(share) }}
                />
              </span>
              {labelled ? (
                <span className={cn("col-start-2 row-start-1 text-right text-[0.8125rem] font-semibold tabular-nums sm:col-start-3", row.subject ? "text-text" : "text-muted")}>
                  {row.shown}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {labelled ? (
        <p className="text-faint mt-3 text-[0.75rem]">{money ? "From zero: below it to the left, above it to the right." : "Out of every decided trade, from none to all."}</p>
      ) : null}
    </div>
  );
}

/* ───────────────────────────────────────────────────────────────────── days ───── */

export function DayPips({ visual, tall = false }: { visual: Extract<InsightVisual, { kind: "days" }>; tall?: boolean }) {
  const days = visual.days;
  let run = 0;
  for (let i = days.length - 1; i >= 0 && days[i]!.green; i -= 1) run += 1;
  return (
    <figure className="m-0">
      <div className={cn("flex", tall ? "gap-1.5" : "gap-1")} role="img" aria-label={`Last ${days.length} trading days, ${run} green in a row at the end`}>
        {days.map((d, i) => {
          const inRun = i >= days.length - run;
          return (
            <span
              key={d.day}
              title={`${dayLabel(d.day)}: ${d.green ? "green" : "not green"}`}
              className={cn(
                "min-w-0 flex-1",
                tall ? "h-12 rounded-md 2xl:h-16" : "aspect-square max-w-4 rounded-[4px]",
                d.green ? (inRun ? "bg-accent" : "bg-accent/35") : "bg-muted/20 ring-1 ring-inset ring-line",
              )}
            />
          );
        })}
      </div>
      <figcaption className="text-faint mt-2.5 text-[0.75rem]">
        <span className="flex justify-between">
          <span>{dayLabel(days[0]!.day)}</span>
          <span>{dayLabel(days.at(-1)!.day)}</span>
        </span>
        <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="bg-accent size-2.5 rounded-[3px]" />This run</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="bg-accent/40 size-2.5 rounded-[3px]" />Green day</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="bg-muted/20 ring-line size-2.5 rounded-[3px] ring-1 ring-inset" />Not green</span>
        </span>
      </figcaption>
    </figure>
  );
}

/* ───────────────────────────────────────────────────────────────────── bars ───── */

export function LossBars({ visual, currency, tall = false }: { visual: Extract<InsightVisual, { kind: "bars" }>; currency: string | null; tall?: boolean }) {
  const max = Math.max(1, ...visual.bars.map((b) => b.minor));
  return (
    <figure className="m-0">
      <div className={cn("flex items-end gap-1.5", tall ? "h-44 2xl:h-72" : "h-24")} role="img" aria-label={`Your ${visual.bars.length} largest losing days, the two largest emphasised`}>
        {visual.bars.map((b, i) => (
          <span
            key={b.day}
            title={`${dayLabel(b.day)}: ${fmt(-b.minor, currency)}`}
            className={cn("min-w-2 flex-1 rounded-t-[4px]", i < visual.emphasised ? "bg-error/75" : "bg-error/25")}
            style={{ height: pct(Math.max(6, (b.minor / max) * 100)) }}
          />
        ))}
      </div>
      <figcaption className="text-faint border-line mt-0 flex justify-between border-t pt-2 text-[0.75rem]">
        <span>Largest losing days, biggest first</span>
      </figcaption>
    </figure>
  );
}

/* ─────────────────────────────────────────────────────────────────── spread ───── */

/** A stable scatter for dot i within a row, so the picture is the same on every render. */
const jitter = (i: number) => {
  const x = Math.sin((i + 1) * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * A comparison, trade by trade: every trade in each group as one dot on a shared zero, the group's
 * average marked on it. The trader sees the two groups' whole shapes, not just their averages, so
 * a gap made of many trades looks different from one made of a few. With no money basis, each
 * trade is a square: won, flat or lost.
 */
export function SpreadChart({ insight, visual, currency, tall = false }: { insight: InsightView; visual: Extract<InsightVisual, { kind: "spread" }>; currency: string | null; tall?: boolean }) {
  const compare = insight.compare;
  const rows = [
    { label: compare?.subject.label ?? "", values: visual.subject, avg: insight.averages?.subject.minor ?? null, avgText: insight.averages?.subject.text ?? null, shown: compare?.subject.value ?? "", subject: true },
    { label: compare?.baseline.label ?? "", values: visual.baseline, avg: insight.averages?.baseline.minor ?? null, avgText: insight.averages?.baseline.text ?? null, shown: compare?.baseline.value ?? "", subject: false },
  ];
  const tone = (subject: boolean) => (subject ? (insight.polarity === "strength" ? "bg-accent" : "bg-text/80") : "bg-muted/45");
  /* A group larger than the picture holds is drawn from an even sample of its trades: said, never implied. */
  const sampled = insight.counts !== null && (visual.subject.length < insight.counts.subject || visual.baseline.length < insight.counts.baseline);
  const sampleNote = sampled ? ` Larger groups show an even sample of ${Math.max(visual.subject.length, visual.baseline.length)} trades.` : "";

  if (visual.unit === "count") {
    return (
      <figure className="m-0 grid gap-5">
        {rows.map((row) => (
          <div key={row.label}>
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-muted text-[0.75rem]">{row.label}</span>
              <span className={cn("text-[0.8125rem] font-semibold tabular-nums", row.subject ? "text-text" : "text-muted")}>{row.shown}</span>
            </div>
            {/* Won first, then flat, then lost: the share reads as a block, the way a win rate is meant. */}
            <div
              className={cn("mt-2 grid w-fit", tall ? "grid-cols-[repeat(20,0.75rem)] gap-1 sm:grid-cols-[repeat(30,0.75rem)]" : "grid-cols-[repeat(20,0.625rem)] gap-[3px]")}
              role="img"
              aria-label={`${row.label}: ${row.values.filter((v) => v > 0).length} won, ${row.values.filter((v) => v < 0).length} lost`}
            >
              {[...row.values].sort((a, b) => b - a).map((v, i) => (
                <span key={i} className={cn("aspect-square rounded-[3px]", v > 0 ? tone(row.subject) : v < 0 ? "bg-line-strong" : "bg-muted/20")} />
              ))}
            </div>
          </div>
        ))}
        <figcaption className="text-faint text-[0.75rem]">Each square is one trade, won first.{sampleNote}</figcaption>
      </figure>
    );
  }

  /*
   * The scale holds nearly every trade; the few beyond it sit at the edge rather than shrinking the
   * rest. Rounded up to a whole unit, so its ends can be named without cents of false precision.
   */
  const magnitudes = [...visual.subject, ...visual.baseline].map(Math.abs).sort((x, y) => x - y);
  const span = Math.max(100, Math.ceil((magnitudes[Math.floor(magnitudes.length * 0.96)] ?? 1) / 100) * 100);
  const at = (v: number) => 50 + (Math.max(-span, Math.min(span, v)) / span) * 48;
  const rowHeight = tall ? "h-24 sm:h-20 2xl:h-28" : "h-20 sm:h-16";
  const clipped = [...visual.subject, ...visual.baseline].filter((v) => Math.abs(v) > span).length;
  /* The ends of the scale, in the scope's own money: what the outermost dots stand for. */
  const edge = (sign: 1 | -1) => (currency ? scaleValue(sign * span, "money", currency) : "");

  return (
    <figure className="m-0">
      {/* What is drawn, said first: a win-rate finding is still pictured trade by trade, in money. */}
      <p className="text-muted mb-7 text-[0.75rem]">Each trade’s result{currency ? `, in ${currency}` : ""}</p>
      <div className="relative">
        {/* Zero, through both groups: losses to its left, gains to its right. */}
        <span aria-hidden="true" className="bg-line-strong absolute inset-y-0 left-1/2 w-px" />
        <span aria-hidden="true" className="text-faint absolute -top-5 left-1/2 -translate-x-1/2 text-[0.75rem] tabular-nums">0</span>
        <span aria-hidden="true" className="text-faint absolute -top-5 left-[2%] text-[0.75rem] tabular-nums">{edge(-1)}</span>
        <span aria-hidden="true" className="text-faint absolute -top-5 right-[2%] text-[0.75rem] tabular-nums">{edge(1)}</span>
        {rows.map((row) => (
          <div key={row.label} className="relative pt-5 first:pt-3">
            {/* On a phone the label takes its own line, so the average named below it never covers it. */}
            <div className="relative h-10 sm:h-5">
              <span className="text-muted absolute top-0 left-0 text-[0.75rem]">{row.label}</span>
              {/* The average, named where its line is drawn. */}
              {row.avgText && row.avg !== null ? (
                <span
                  className={cn("bg-surface/80 absolute bottom-0 z-10 -translate-x-1/2 rounded px-1 text-[0.8125rem] font-semibold whitespace-nowrap tabular-nums sm:top-0 sm:bottom-auto", toneClass(row.avg > 0 ? "gain" : row.avg < 0 ? "loss" : null) ?? (row.subject ? "text-text" : "text-muted"))}
                  style={{ left: pct(Math.min(88, Math.max(12, at(row.avg)))) }}
                >
                  avg {row.avgText}
                </span>
              ) : null}
            </div>
            <div className={cn("relative mt-1", rowHeight)} role="img" aria-label={`${row.label}: ${row.values.length} trades, average ${row.shown}`}>
              {row.values.map((v, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  /*
                   * Green means a gain everywhere in Vertsai: in a strength's group a losing trade is drawn in
                   * the neutral tone, never green. An opportunity's group is drawn whole, losses included,
                   * because they are what the finding is about.
                   */
                  className={cn("absolute size-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-80 sm:size-[7px]", row.subject && insight.polarity === "strength" && v < 0 ? "bg-muted/70" : tone(row.subject))}
                  style={{ left: pct(at(v)), top: pct(12 + jitter(i + (row.subject ? 0 : 977)) * 76) }}
                />
              ))}
              {row.avg !== null ? (
                <span aria-hidden="true" className={cn("absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full", row.subject ? (insight.polarity === "strength" ? "bg-accent" : "bg-text") : "bg-muted")} style={{ left: pct(at(row.avg)) }} />
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <figcaption className="text-faint mt-3 text-[0.75rem]">
        Each dot is one trade. The line through each group is its average.{clipped ? ` ${clipped} larger ${clipped === 1 ? "trade sits" : "trades sit"} on the edges.` : ""}
        {sampleNote}
      </figcaption>
    </figure>
  );
}

/* ─────────────────────────────────────────────────────────────── accounts ───── */

/**
 * One pattern, found separately in several accounts: per account, its two groups as bars from one
 * zero. A result below zero grows left in the loss red, above zero grows right in the gain green,
 * so direction and colour say what happened before any number is read; the comparison group is
 * the same colour, held back. Each value sits on the side its sign points to. Labels are on the
 * rows themselves, not in a legend to look up.
 *
 * Each account is drawn on its own scale and in its own currency: bar lengths compare the two
 * groups inside an account, never one account with another, and nothing is added together. A win
 * rate has no sign, so those rows are drawn from the left in neutral tones instead.
 */
export function AccountsChart({ insight }: { insight: InsightView }) {
  const labels = [insight.subjectLabel, insight.comparedWith ?? "The rest"];
  const anyMoney = insight.accounts.some((a) => a.unit === "money");
  const anyRate = insight.accounts.some((a) => a.unit !== "money");
  /*
   * One grid for every row: [negative value][bar, left half][bar, right half][positive value], with the
   * label above on a phone and in its own first column from sm. Value columns size to their numbers,
   * so a large amount never overflows, and the bar halves share what is left.
   */
  const ROW =
    "grid grid-cols-[minmax(3.5rem,max-content)_minmax(0,1fr)_minmax(0,1fr)_minmax(3.5rem,max-content)] items-center gap-x-3 gap-y-1.5 @lg:grid-cols-[minmax(0,7.5rem)_minmax(5rem,max-content)_minmax(0,1fr)_minmax(0,1fr)_minmax(5rem,max-content)]";
  return (
    /*
     * Laid out by the room the evidence panel actually has, not by the window: at 2xl the panel sits
     * beside the finding and can be narrower than a phone, so each account's rows ask its own width.
     */
    <div className="@container">
    <figure className="m-0 max-w-[40rem] @4xl:max-w-none">
      {/*
       * On a wide panel the accounts sit side by side, each with its own axis. Stacked, each block
       * keeps its own name and its own zero: lengths compare the two groups inside one account.
       */}
      <ul className="grid gap-7 @4xl:grid-cols-2 @4xl:gap-x-14">
        {insight.accounts.map((row) => {
          const money = row.unit === "money";
          const max = Math.max(Math.abs(row.subjectValue), Math.abs(row.baselineValue)) || 1;
          const groups = [
            { label: labels[0]!, value: row.subjectValue, text: row.subject, tone: row.subjectTone, subject: true },
            { label: labels[1]!, value: row.baselineValue, text: row.baseline, tone: row.baselineTone, subject: false },
          ];
          return (
            <li key={row.name} className="@container">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                {/* The account's name is the point of the block: it wraps, never truncates. */}
                <span className="text-text min-w-0 text-small font-medium break-words">{row.name}</span>
                <span className="text-faint basis-full text-[0.75rem] tabular-nums @lg:basis-auto">{row.trades}</span>
              </div>
              <div className="mt-3 grid gap-3">
                {groups.map((g, i) => {
                  const negative = money && g.value < 0;
                  const share = money ? (g.value === 0 ? 0 : Math.max(0.06, Math.abs(g.value) / max)) : Math.max(0, Math.min(1, g.value));
                  /*
                   * Shapes, not text: the sign's own colour at full strength (in daylight the deeper emerald, so
                   * a gain bar keeps 3:1 against the panel). The finding's group and its comparison are told
                   * apart by weight, a full bar and a thinner one, not by fading the comparison below 3:1.
                   */
                  const fill = money
                    ? g.tone === "loss"
                      ? "bg-error"
                      : g.tone === "gain"
                        ? "bg-accent in-[[data-theme=light]]:bg-accent-deep"
                        : "bg-muted/60"
                    : g.subject ? "bg-text/70" : "bg-muted/60";
                  const valueClass = cn(
                    "text-small whitespace-nowrap tabular-nums",
                    g.subject ? "font-semibold" : "opacity-85",
                    toneClass(g.tone) ?? (g.subject ? "text-text" : "text-muted"),
                  );
                  return (
                    <div key={g.label} className={ROW}>
                      <span className={cn("col-span-4 text-[0.75rem] @lg:col-span-1 @lg:col-start-1", g.subject ? "text-text/85" : "text-muted")}>{g.label}</span>
                      {/*
                       * The value's column, on the side its sign points to: it reserves the number's width
                       * (so no amount overflows) and is what a screen reader reads. The number a sighted
                       * reader sees is drawn at the bar's tip, below.
                       */}
                      {money ? (
                        /*
                         * Money: both value columns reserve the width of both of this account's numbers, so
                         * every row in the account shares one zero line; the numbers themselves sit at the tips.
                         */
                        <>
                          <span className="sr-only">{g.text}</span>
                          {[1, 4].map((col) => (
                            <span key={col} aria-hidden="true" className={cn("row-start-2 grid opacity-0 @lg:row-start-1", col === 1 ? "col-start-1 @lg:col-start-2" : "col-start-4 @lg:col-start-5")}>
                              {groups.map((other) => (
                                <span key={other.label} className={cn(valueClass, "[grid-area:1/1]")}>
                                  {other.text}
                                </span>
                              ))}
                            </span>
                          ))}
                        </>
                      ) : (
                        <span className="col-start-4 row-start-2 @lg:col-start-5 @lg:row-start-1">
                          <span className={valueClass}>{g.text}</span>
                        </span>
                      )}
                      {/* The bar: from zero, in the sign's colour; a win rate from the left, neutral, inside its 0 to 100% frame. */}
                      <span aria-hidden="true" className="relative col-span-2 col-start-2 row-start-2 block h-2.5 @lg:col-start-3 @lg:row-start-1">
                        {money ? (
                          <span className="bg-muted/70 absolute -inset-y-2 left-1/2 w-px" />
                        ) : (
                          <span className="bg-line/60 absolute inset-0 rounded-full" />
                        )}
                        {money && g.value === 0 ? <span className="bg-muted absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full" /> : null}
                        <span
                          className={cn("absolute", g.subject ? "inset-y-0" : "inset-y-[3px]", fill, money ? (negative ? "rounded-l-full" : "rounded-r-full") : "rounded-full")}
                          style={money ? (negative ? { right: "50%", width: pct(share * 50) } : { left: "50%", width: pct(share * 50) }) : { left: 0, width: pct(share * 100) }}
                        />
                        {/* The number at the bar's tip, outside it, on its own side of zero. */}
                        {money ? (
                          <span
                            className={cn(valueClass, "absolute top-1/2 -translate-y-1/2")}
                            style={negative ? { right: `calc(50% + ${pct(share * 50)} + 0.5rem)` } : { left: `calc(50% + ${pct(share * 50)} + 0.5rem)` }}
                          >
                            {g.text}
                          </span>
                        ) : null}
                        {/* Zero, named once under its line, so left reads as below it and right as above. */}
                        {money && i === groups.length - 1 ? (
                          <span className="text-faint absolute top-full left-1/2 mt-2 -translate-x-1/2 text-[0.75rem] leading-none tabular-nums">0</span>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>
              {money ? <div aria-hidden="true" className="h-5" /> : null}
            </li>
          );
        })}
      </ul>
      <figcaption className="text-faint mt-5 max-w-[62ch] text-[0.75rem] leading-relaxed">
        {anyMoney ? "Average result per trade, each account in its own currency. " : ""}
        {anyRate ? "Win rate, out of every decided trade. " : ""}
        Each account is scaled independently: compare the two bars within an account, not across accounts. Results from different accounts are never added together.
      </figcaption>
    </figure>
    </div>
  );
}

/** The picture for a finding, or null when its figures say it better on their own. */
export function InsightVisualFor({ insight, currency, animate = false, tall = false }: { insight: InsightView; currency: string | null; animate?: boolean; tall?: boolean }) {
  const v = insight.visual;
  if (v?.kind === "curve") return <CurveChart visual={v} label={insight.compare?.subject.label ?? "Recent"} currency={currency} animate={animate} tall={tall} />;
  if (v?.kind === "days") return <DayPips visual={v} tall={tall} />;
  if (v?.kind === "bars") return <LossBars visual={v} currency={currency} tall={tall} />;
  if (v?.kind === "spread") return <SpreadChart insight={insight} visual={v} currency={currency} tall={tall} />;
  if (v?.kind === "accounts") return <AccountsChart insight={insight} />;
  return insight.bars ? <CompareBars insight={insight} /> : null;
}
