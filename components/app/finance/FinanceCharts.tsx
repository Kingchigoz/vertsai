"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { currencyExponent } from "@/lib/trading/money";

import { axisMoney, money, signedMoney } from "./format";

/*
 * Three small charts, not a charting library.
 *
 * Each is drawn at the pixel width it is given (measured, never a stretched viewBox)
 * so text and marks keep their size at every width. Each has one money axis from zero,
 * include a hidden table of the same numbers for screen readers, and answer the keyboard:
 * focus the chart, then the arrow keys step through months with the tooltip following.
 * Tooltips are clamped inside the chart so they never leave it at either edge.
 */

export interface CashFlowPoint {
  month: string;
  label: string;
  longLabel: string;
  inMinor: number;
  outMinor: number;
  netMinor: number;
  cumulativeMinor: number;
}

export interface MonthlyPoint {
  month: string;
  label: string;
  longLabel: string;
  amountMinor: number;
}

const PAD = { top: 10, right: 8, bottom: 24, left: 52 };

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    setSize({ width: node.clientWidth, height: node.clientHeight });
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Round, readable tick steps on the major unit: 1, 2, 2.5 or 5 times a power of ten. */
function niceTicks(minMajor: number, maxMajor: number, count = 4): number[] {
  const span = Math.max(maxMajor - minMajor, 1e-9);
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  const start = Math.floor(minMajor / step) * step;
  const end = Math.ceil(maxMajor / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

/** A bar whose far end is rounded and whose baseline end is square. */
function barPath(x: number, from: number, to: number, width: number, radius = 3): string {
  const h = Math.abs(to - from);
  if (h < 0.5) return "";
  const r = Math.min(radius, width / 2, h);
  const up = to < from;
  const y0 = from;
  const y1 = to;
  if (up) {
    return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + width - r}Q${x + width},${y1} ${x + width},${y1 + r}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + width - r}Q${x + width},${y1} ${x + width},${y1 - r}V${y0}Z`;
}

function useSteppedIndex(count: number) {
  const [active, setActive] = useState<number | null>(null);
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (count === 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setActive((current) => {
        const base = current ?? (event.key === "ArrowRight" ? -1 : count);
        return Math.min(count - 1, Math.max(0, base + (event.key === "ArrowRight" ? 1 : -1)));
      });
    } else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(count - 1);
    else if (event.key === "Escape") setActive(null);
  };
  return { active, setActive, onKeyDown };
}

function Tooltip({ x, width, children }: { x: number; width: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(x);
  useEffect(() => {
    const tip = ref.current?.offsetWidth ?? 0;
    // Beside the point, flipped to the other side near the right edge, never outside the chart.
    const preferred = x + 12 + tip > width - 4 ? x - 12 - tip : x + 12;
    setLeft(Math.min(Math.max(4, preferred), Math.max(4, width - tip - 4)));
  }, [x, width]);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="border-line-strong bg-surface-raised text-text pointer-events-none absolute top-1 z-10 min-w-[9.5rem] rounded-lg border px-3 py-2 text-[0.75rem] leading-relaxed shadow-lg"
      style={{ left }}
    >
      {children}
    </div>
  );
}

function Swatch({ color, line = false }: { color: string; line?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block shrink-0", line ? "h-0.5 w-3 rounded-full" : "size-2 rounded-[3px]")}
      style={{ background: color }}
    />
  );
}

/** The cash-flow key: every series is named, so no series is colour alone. */
export function CashFlowLegend({ className }: { className?: string }) {
  return (
    <div className={cn("text-muted flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[0.75rem]", className)}>
      <span className="flex items-center gap-1.5"><Swatch color={IN_COLOR} />Money in</span>
      <span className="flex items-center gap-1.5"><Swatch color={OUT_COLOR} />Money out</span>
      <span className="flex items-center gap-1.5"><Swatch color={NET_COLOR} line />Running net</span>
    </div>
  );
}

const IN_COLOR = "var(--fin-1)";
const OUT_COLOR = "var(--color-error)";
const NET_COLOR = "var(--color-text)";

/**
 * Money in and money out each month on one axis, with the running net drawn over them.
 * In rises above zero in the brand's emerald; out falls below it in the product's loss red,
 * because an outflow is negative money, which is exactly what that red is reserved for.
 */
export function CashFlowChart({
  data,
  currency,
  height = 190,
  heightClassName,
  label,
  showLegend = true,
}: {
  data: readonly CashFlowPoint[];
  currency: string;
  /** The fixed height, unless heightClassName sizes the chart from its surroundings instead. */
  height?: number;
  heightClassName?: string;
  label: string;
  /** Off when the panel header already carries the legend; it still shows on phones, where the header does not. */
  showLegend?: boolean;
}) {
  const [holder, measured] = useSize<HTMLDivElement>();
  const width = measured.width;
  if (heightClassName) height = measured.height || height;
  const { active, setActive, onKeyDown } = useSteppedIndex(data.length);
  const tableId = useId();
  const unit = 10 ** currencyExponent(currency);

  const majors = data.flatMap((d) => [d.inMinor / unit, -d.outMinor / unit, d.cumulativeMinor / unit]);
  const ticks = niceTicks(Math.min(0, ...majors), Math.max(0, ...majors));
  const lo = ticks[0];
  const hi = ticks.at(-1)!;
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const y = (major: number) => PAD.top + ((hi - major) / (hi - lo || 1)) * plotH;
  const slot = data.length > 0 ? plotW / data.length : 0;
  const barW = Math.max(3, Math.min(16, slot * 0.3));
  const cx = (i: number) => PAD.left + slot * i + slot / 2;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 40))));
  const line = data.map((d, i) => `${i === 0 ? "M" : "L"}${cx(i)},${y(d.cumulativeMinor / unit)}`).join("");
  const current = active === null ? null : data[active];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <CashFlowLegend className={cn("mb-1", !showLegend && "sm:hidden")} />
      <div
        ref={holder}
        tabIndex={0}
        role="group"
        aria-label={`${label}. Use the left and right arrow keys to read each month.`}
        aria-describedby={tableId}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className={cn("focus-visible:outline-accent relative shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2", heightClassName)}
        style={heightClassName ? undefined : { height }}
      >
        {width > 0 ? (
          <svg width={width} height={height} aria-hidden="true" className="block overflow-visible">
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" strokeWidth={1} />
                <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-faint text-[0.6875rem] tabular-nums">
                  {axisMoney(tick, currency)}
                </text>
              </g>
            ))}
            <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeWidth={1} />
            {data.map((d, i) => (
              <g key={d.month} opacity={active === null || active === i ? 1 : 0.45}>
                <path d={barPath(cx(i) - barW - 1, y(0), y(d.inMinor / unit), barW)} fill={IN_COLOR} />
                <path d={barPath(cx(i) + 1, y(0), y(-d.outMinor / unit), barW)} fill={OUT_COLOR} />
              </g>
            ))}
            {data.length > 1 ? <path d={line} fill="none" stroke={NET_COLOR} strokeOpacity={0.85} strokeWidth={2} strokeLinejoin="round" /> : null}
            {data.map((d, i) =>
              i % labelEvery === 0 || i === data.length - 1 ? (
                <text key={d.month} x={cx(i)} y={height - 6} textAnchor="middle" className="fill-faint text-[0.6875rem]">
                  {d.label}
                </text>
              ) : null,
            )}
            {current ? (
              <>
                <line x1={cx(active!)} x2={cx(active!)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--color-line-strong)" strokeDasharray="3 3" />
                <circle cx={cx(active!)} cy={y(current.cumulativeMinor / unit)} r={4} fill={NET_COLOR} stroke="var(--color-surface)" strokeWidth={2} />
              </>
            ) : null}
            {data.map((d, i) => (
              <rect
                key={d.month}
                x={PAD.left + slot * i}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="transparent"
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
              />
            ))}
          </svg>
        ) : (
          /* Holds the chart's place until it can measure itself; no figure is drawn. */
          <div aria-hidden="true" className="border-line h-full w-full rounded-lg border border-dashed opacity-60" />
        )}
        {current && width > 0 ? (
          <Tooltip x={cx(active!)} width={width}>
            <p className="text-text font-medium">{current.longLabel}</p>
            <p className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={IN_COLOR} />In</span><span className="tabular-nums">{money(current.inMinor, currency)}</span></p>
            <p className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={OUT_COLOR} />Out</span><span className="tabular-nums">{money(current.outMinor, currency)}</span></p>
            <p className="border-line mt-1 flex justify-between gap-4 border-t pt-1"><span>Month net</span><span className="tabular-nums">{signedMoney(current.netMinor, currency)}</span></p>
            <p className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={NET_COLOR} line />Running net</span><span className="tabular-nums">{signedMoney(current.cumulativeMinor, currency)}</span></p>
          </Tooltip>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {current ? `${current.longLabel}: in ${money(current.inMinor, currency)}, out ${money(current.outMinor, currency)}, running net ${signedMoney(current.cumulativeMinor, currency)}.` : ""}
        </p>
      </div>
      {/* Hidden by its wrapper, not by the table: a table ignores the 1px width and would widen the page. */}
      <div className="sr-only">
        <table id={tableId}>
          <caption>{label}</caption>
          <thead><tr><th scope="col">Month</th><th scope="col">Money in</th><th scope="col">Money out</th><th scope="col">Running net</th></tr></thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month}><th scope="row">{d.longLabel}</th><td>{money(d.inMinor, currency)}</td><td>{money(d.outMinor, currency)}</td><td>{signedMoney(d.cumulativeMinor, currency)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export interface PersonalFlowPoint {
  month: string;
  label: string;
  longLabel: string;
  depositedMinor: number;
  withdrawnMinor: number;
  expensesMinor: number;
  creditsMinor: number;
  netMinor: number;
  cumulativeMinor: number;
}

/*
 * A personal account's cash flow, seen from the trader's side: what came back to them rises
 * above zero, what they put in or spent falls below it, and the line is the running net.
 * A deposit is drawn in the neutral slate, never the loss red, because funding an account
 * is not a loss; only an expense, money actually spent, is red.
 */
const WITHDRAWN_COLOR = "var(--fin-1)";
const CREDIT_COLOR = "var(--fin-4)";
const DEPOSIT_COLOR = "var(--fin-other)";
const EXPENSE_COLOR = "var(--color-error)";

/** The personal cash-flow key. Credits only appear when there are any to draw. */
export function PersonalFlowLegend({ credits = false, className }: { credits?: boolean; className?: string }) {
  return (
    <div className={cn("text-muted flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[0.75rem]", className)}>
      <span className="flex items-center gap-1.5"><Swatch color={DEPOSIT_COLOR} />Deposited</span>
      <span className="flex items-center gap-1.5"><Swatch color={WITHDRAWN_COLOR} />Withdrawn</span>
      <span className="flex items-center gap-1.5"><Swatch color={EXPENSE_COLOR} />Expenses</span>
      {credits ? <span className="flex items-center gap-1.5"><Swatch color={CREDIT_COLOR} />Refunds &amp; other income</span> : null}
      <span className="flex items-center gap-1.5"><Swatch color={NET_COLOR} line />Net cash flow</span>
    </div>
  );
}

export function PersonalFlowChart({
  data,
  currency,
  height = 190,
  heightClassName,
  label,
  showLegend = true,
}: {
  data: readonly PersonalFlowPoint[];
  currency: string;
  height?: number;
  heightClassName?: string;
  label: string;
  showLegend?: boolean;
}) {
  const [holder, measured] = useSize<HTMLDivElement>();
  const width = measured.width;
  if (heightClassName) height = measured.height || height;
  const { active, setActive, onKeyDown } = useSteppedIndex(data.length);
  const tableId = useId();
  const unit = 10 ** currencyExponent(currency);
  const credits = data.some((d) => d.creditsMinor > 0);

  const majors = data.flatMap((d) => [
    (d.withdrawnMinor + d.creditsMinor) / unit,
    -(d.depositedMinor + d.expensesMinor) / unit,
    d.cumulativeMinor / unit,
  ]);
  const ticks = niceTicks(Math.min(0, ...majors), Math.max(0, ...majors));
  const lo = ticks[0];
  const hi = ticks.at(-1)!;
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const y = (major: number) => PAD.top + ((hi - major) / (hi - lo || 1)) * plotH;
  const slot = data.length > 0 ? plotW / data.length : 0;
  const barW = Math.max(3, Math.min(16, slot * 0.3));
  const cx = (i: number) => PAD.left + slot * i + slot / 2;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 40))));
  const line = data.map((d, i) => `${i === 0 ? "M" : "L"}${cx(i)},${y(d.cumulativeMinor / unit)}`).join("");
  const current = active === null ? null : data[active];

  /* Two stacked segments on one bar: the outer one carries the rounded end. */
  const stack = (x: number, inner: number, outer: number, sign: 1 | -1, innerColor: string, outerColor: string) => {
    const innerEnd = (sign * inner) / unit;
    const outerEnd = (sign * (inner + outer)) / unit;
    return (
      <>
        <path d={barPath(x, y(0), y(innerEnd), barW, outer > 0 ? 0 : 3)} fill={innerColor} />
        {outer > 0 ? <path d={barPath(x, y(innerEnd), y(outerEnd), barW)} fill={outerColor} /> : null}
      </>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PersonalFlowLegend credits={credits} className={cn("mb-1", !showLegend && "sm:hidden")} />
      <div
        ref={holder}
        tabIndex={0}
        role="group"
        aria-label={`${label}. Use the left and right arrow keys to read each month.`}
        aria-describedby={tableId}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className={cn("focus-visible:outline-accent relative shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2", heightClassName)}
        style={heightClassName ? undefined : { height }}
      >
        {width > 0 ? (
          <svg width={width} height={height} aria-hidden="true" className="block overflow-visible">
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" strokeWidth={1} />
                <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-faint text-[0.6875rem] tabular-nums">
                  {axisMoney(tick, currency)}
                </text>
              </g>
            ))}
            <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeWidth={1} />
            {data.map((d, i) => (
              <g key={d.month} opacity={active === null || active === i ? 1 : 0.45}>
                {stack(cx(i) - barW - 1, d.withdrawnMinor, d.creditsMinor, 1, WITHDRAWN_COLOR, CREDIT_COLOR)}
                {stack(cx(i) + 1, d.depositedMinor, d.expensesMinor, -1, DEPOSIT_COLOR, EXPENSE_COLOR)}
              </g>
            ))}
            {data.length > 1 ? <path d={line} fill="none" stroke={NET_COLOR} strokeOpacity={0.85} strokeWidth={2} strokeLinejoin="round" /> : null}
            {data.map((d, i) =>
              i % labelEvery === 0 || i === data.length - 1 ? (
                <text key={d.month} x={cx(i)} y={height - 6} textAnchor="middle" className="fill-faint text-[0.6875rem]">
                  {d.label}
                </text>
              ) : null,
            )}
            {current ? (
              <>
                <line x1={cx(active!)} x2={cx(active!)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--color-line-strong)" strokeDasharray="3 3" />
                <circle cx={cx(active!)} cy={y(current.cumulativeMinor / unit)} r={4} fill={NET_COLOR} stroke="var(--color-surface)" strokeWidth={2} />
              </>
            ) : null}
            {data.map((d, i) => (
              <rect key={d.month} x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
            ))}
          </svg>
        ) : (
          /* Holds the chart's place until it can measure itself; no figure is drawn. */
          <div aria-hidden="true" className="border-line h-full w-full rounded-lg border border-dashed opacity-60" />
        )}
        {current && width > 0 ? (
          <Tooltip x={cx(active!)} width={width}>
            <p className="text-text font-medium">{current.longLabel}</p>
            <p className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={DEPOSIT_COLOR} />Deposited</span><span className="tabular-nums">{money(current.depositedMinor, currency)}</span></p>
            <p className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={WITHDRAWN_COLOR} />Withdrawn</span><span className="tabular-nums">{money(current.withdrawnMinor, currency)}</span></p>
            <p className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={EXPENSE_COLOR} />Expenses</span><span className="tabular-nums">{money(current.expensesMinor, currency)}</span></p>
            {credits ? <p className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={CREDIT_COLOR} />Refunds &amp; other income</span><span className="tabular-nums">{money(current.creditsMinor, currency)}</span></p> : null}
            <p className="border-line mt-1 flex justify-between gap-4 border-t pt-1"><span>Month net</span><span className="tabular-nums">{signedMoney(current.netMinor, currency)}</span></p>
            <p className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><Swatch color={NET_COLOR} line />Net cash flow</span><span className="tabular-nums">{signedMoney(current.cumulativeMinor, currency)}</span></p>
          </Tooltip>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {current
            ? `${current.longLabel}: deposited ${money(current.depositedMinor, currency)}, withdrawn ${money(current.withdrawnMinor, currency)}, expenses ${money(current.expensesMinor, currency)}${credits ? `, refunds and other income ${money(current.creditsMinor, currency)}` : ""}, net cash flow ${signedMoney(current.cumulativeMinor, currency)}.`
            : ""}
        </p>
      </div>
      <div className="sr-only">
        <table id={tableId}>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Month</th><th scope="col">Deposited</th><th scope="col">Withdrawn</th><th scope="col">Expenses</th>
              {credits ? <th scope="col">Refunds and other income</th> : null}
              <th scope="col">Net cash flow</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month}>
                <th scope="row">{d.longLabel}</th><td>{money(d.depositedMinor, currency)}</td><td>{money(d.withdrawnMinor, currency)}</td><td>{money(d.expensesMinor, currency)}</td>
                {credits ? <td>{money(d.creditsMinor, currency)}</td> : null}
                <td>{signedMoney(d.cumulativeMinor, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One amount per month, from zero. Used for payout history and evaluation spend. */
export function MonthlyBars({
  data,
  currency,
  height = 170,
  label,
  seriesLabel,
  color = "var(--fin-1)",
}: {
  data: readonly MonthlyPoint[];
  currency: string;
  height?: number;
  label: string;
  seriesLabel: string;
  color?: string;
}) {
  const [holder, { width }] = useSize<HTMLDivElement>();
  const { active, setActive, onKeyDown } = useSteppedIndex(data.length);
  const tableId = useId();
  const unit = 10 ** currencyExponent(currency);
  const ticks = niceTicks(0, Math.max(...data.map((d) => d.amountMinor / unit), 0));
  const hi = ticks.at(-1)!;
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const y = (major: number) => PAD.top + ((hi - major) / (hi || 1)) * plotH;
  const slot = data.length > 0 ? plotW / data.length : 0;
  const barW = Math.max(4, Math.min(28, slot * 0.55));
  const cx = (i: number) => PAD.left + slot * i + slot / 2;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 40))));
  const current = active === null ? null : data[active];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={holder}
        tabIndex={0}
        role="group"
        aria-label={`${label}. Use the left and right arrow keys to read each month.`}
        aria-describedby={tableId}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className="focus-visible:outline-accent relative shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ height }}
      >
        {width > 0 ? (
          <svg width={width} height={height} aria-hidden="true" className="block overflow-visible">
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--color-line-strong)" : "var(--color-line)"} strokeWidth={1} />
                <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-faint text-[0.6875rem] tabular-nums">
                  {axisMoney(tick, currency)}
                </text>
              </g>
            ))}
            {data.map((d, i) => (
              <path
                key={d.month}
                d={barPath(cx(i) - barW / 2, y(0), y(d.amountMinor / unit), barW)}
                fill={color}
                opacity={active === null || active === i ? 1 : 0.45}
              />
            ))}
            {data.map((d, i) =>
              i % labelEvery === 0 || i === data.length - 1 ? (
                <text key={d.month} x={cx(i)} y={height - 6} textAnchor="middle" className="fill-faint text-[0.6875rem]">
                  {d.label}
                </text>
              ) : null,
            )}
            {data.map((d, i) => (
              <rect key={d.month} x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
            ))}
          </svg>
        ) : (
          /* Holds the chart's place until it can measure itself; no figure is drawn. */
          <div aria-hidden="true" className="border-line h-full w-full rounded-lg border border-dashed opacity-60" />
        )}
        {current && width > 0 ? (
          <Tooltip x={cx(active!)} width={width}>
            <p className="text-text font-medium">{current.longLabel}</p>
            <p className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5"><Swatch color={color} />{seriesLabel}</span>
              <span className="tabular-nums">{money(current.amountMinor, currency)}</span>
            </p>
          </Tooltip>
        ) : null}
        <p className="sr-only" aria-live="polite">{current ? `${current.longLabel}: ${money(current.amountMinor, currency)}.` : ""}</p>
      </div>
      <div className="sr-only">
        <table id={tableId}>
          <caption>{label}</caption>
          <thead><tr><th scope="col">Month</th><th scope="col">{seriesLabel}</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.month}><th scope="row">{d.longLabel}</th><td>{money(d.amountMinor, currency)}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
