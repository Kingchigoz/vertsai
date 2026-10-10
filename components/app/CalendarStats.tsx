import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CircleDollarSign,
  ListChecks,
  Scale,
  Target,
  TriangleAlert,
  Trophy,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/cn";
import { formatMoney, formatPnl } from "@/lib/trading/money";
import { formatProfitFactor, type SetupResult } from "@/lib/trading/account-analytics";
import type { MonthKey } from "@/lib/trading/calendar";
import {
  monthSetups,
  monthWeekdays,
  pnlCurve,
  recentMonths,
  sideSplit,
  type CurvePoint,
  type MonthComparison,
  type MonthResult,
  type MonthStats,
} from "@/lib/trading/calendar-stats";
import type { Trade } from "@/lib/trading/trades";
import type { EquityHistoryRead } from "@/app/app/accounts/[accountId]/equity-history";
import { topSetups } from "@/app/app/accounts/[accountId]/top-setups";
import { PerformanceByDay, PerformanceBySetup } from "@/components/app/AccountProPanels";
import { Ring } from "@/components/app/AccountMicroCharts";

/**
 * Calendar Stats: what the selected account's selected month came to.
 *
 * ─── Every panel is a view of the same loaded data ─────────────────────────────────
 *
 * The page reads the month's Trades, the previous month's, the day rollups and the setup
 * names — once each — and every figure here is derived from those through
 * lib/trading/calendar-stats.ts. No panel reads for itself, and no tooltip reads at all: a
 * tooltip shows the value its bar or point was already drawn from.
 *
 * ─── A month that could not be read is not summarised ──────────────────────────────
 *
 * `stats` is null when the month's Trades were not read completely, and every month figure
 * is then withheld with one plain notice, rather than a partial total shown as final. The
 * six-month view depends only on the day rollups and still stands on its own.
 */

type Tone = "gain" | "loss" | "plain";

const tone = (minor: number|null): Tone => (minor!==null&&minor > 0 ? "gain" : minor!==null&&minor < 0 ? "loss" : "plain");
const toneText = (t: Tone) => (t === "gain" ? "text-accent" : t === "loss" ? "text-error" : "text-text");
const money = (minor: number, currency: string) => formatMoney({ minor, currency });
const pnl = (minor: number|null, currency: string) => minor===null?"Unavailable":formatPnl({ minor, currency });

const SURFACE = "border-line bg-surface min-w-0 rounded-xl border";

/*
 * Large-screen proportions, as multiples of --calendar-wide (CalendarLayout): zero at 1920
 * and below, 640px at 2560. The charts gain height as they gain width, so a 1,000px-wide
 * chart is not drawn 168px tall; the bottom row grows less, since its panels are lists and
 * a donut rather than plots. Each chart is still drawn at its real size, never scaled.
 */
const CHART_GROWTH = "var(--calendar-wide, 0px) * 0.15";
const ROW_BODY: React.CSSProperties = { height: "calc(9.5rem + var(--calendar-wide, 0px) * 0.075)" };
const DONUT = "calc(96px + var(--calendar-wide, 0px) * 0.09)";

export function CalendarStats({
  month,
  monthLabel,
  previousMonthLabel,
  currency,
  trades,
  stats,
  comparison,
  history,
  setupNames,
}: {
  month: MonthKey;
  monthLabel: string;
  previousMonthLabel: string;
  currency: string;
  /** The month's Trades, or null when they were not read completely. */
  trades: readonly Trade[] | null;
  stats: MonthStats | null;
  comparison: MonthComparison | null;
  history: EquityHistoryRead<{ days: { tradingDay: string; netPnlMinor: number|null }[]; truncated: boolean }>;
  /** Setup id → name, or null when the names could not be read. */
  setupNames: ReadonlyMap<string, string> | null;
}) {
  const vs = `vs. ${previousMonthLabel}`;

  return (
    <div className="flex flex-col gap-3.5">
      {stats === null || trades === null ? (
        <p
          role="status"
          className="border-caution/40 bg-caution/8 text-muted rounded-xl border px-4 py-3 text-[0.8125rem]"
        >
          {monthLabel} could not be read completely, so its statistics are withheld rather than
          shown from part of the month.
        </p>
      ) : (
        <>
          {/* ── the month, against the one before it ─────────────────────────── */}
          <section aria-label="Month summary" className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            <HeadlineCard
              icon={CircleDollarSign}
              label="Total P&L"
              value={pnl(stats.totals.netPnlMinor, currency)}
              valueTone={tone(stats.totals.netPnlMinor)}
              delta={
                comparison?.pnlDeltaMinor == null
                  ? null
                  : { text: pnl(comparison.pnlDeltaMinor, currency), direction: Math.sign(comparison.pnlDeltaMinor), colored: true }
              }
              vs={vs}
            />
            <HeadlineCard
              icon={ListChecks}
              label="Total Trades"
              value={String(stats.totals.trades)}
              delta={
                comparison?.tradesChange == null
                  ? null
                  : {
                      text: `${Math.abs(Math.round(comparison.tradesChange * 100))}%`,
                      direction: Math.sign(comparison.tradesChange),
                      /* More trades is not better or worse, so the change is not coloured. */
                      colored: false,
                    }
              }
              vs={vs}
            />
            <HeadlineCard
              icon={Target}
              label="Win Rate"
              value={stats.winRate === null ? "—" : `${Math.round(stats.winRate * 100)}%`}
              delta={
                comparison?.winRateDeltaPoints == null
                  ? null
                  : {
                      text: `${Math.abs(comparison.winRateDeltaPoints).toFixed(1)} pts`,
                      direction: Math.sign(Math.round(comparison.winRateDeltaPoints * 10)),
                      colored: true,
                    }
              }
              vs={vs}
            />
            <HeadlineCard
              icon={Scale}
              label="Profit Factor"
              value={formatProfitFactor(stats.profitFactor)}
              delta={
                comparison?.profitFactorDelta == null
                  ? null
                  : {
                      text: Math.abs(comparison.profitFactorDelta).toFixed(2),
                      direction: Math.sign(Math.round(comparison.profitFactorDelta * 100)),
                      colored: true,
                    }
              }
              vs={vs}
            />
          </section>

          {/* ── how the month was made ────────────────────────────────────────── */}
          <section aria-label="Month detail" className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-6">
            <DetailCard
              label="Avg. Win"
              value={stats.avgWinMinor === null ? "—" : money(stats.avgWinMinor, currency)}
              valueClass={stats.avgWinMinor === null ? undefined : "text-accent"}
              icon={<ArrowUpRight className="text-accent size-4" strokeWidth={2} aria-hidden="true" />}
            />
            <DetailCard
              label="Avg. Loss"
              value={stats.avgLossMinor === null ? "—" : pnl(stats.avgLossMinor, currency)}
              valueClass={stats.avgLossMinor === null ? undefined : "text-error"}
              icon={<ArrowDownRight className="text-error size-4" strokeWidth={2} aria-hidden="true" />}
            />
            <DetailCard
              label="Best Day"
              value={stats.bestDay ? pnl(stats.bestDay.netPnlMinor, currency) : "—"}
              valueClass={stats.bestDay ? "text-accent" : undefined}
              note={stats.bestDay ? shortDate(stats.bestDay.tradingDay) : stats.tradedDays > 0 ? stats.totals.netPnlMinor === null ? "Daily financial results unavailable" : "No profitable day" : null}
              icon={<Trophy className="text-accent size-4" strokeWidth={2} aria-hidden="true" />}
            />
            <DetailCard
              label="Worst Day"
              value={stats.worstDay ? pnl(stats.worstDay.netPnlMinor, currency) : "—"}
              valueClass={stats.worstDay ? "text-error" : undefined}
              note={stats.worstDay ? shortDate(stats.worstDay.tradingDay) : stats.tradedDays > 0 ? stats.totals.netPnlMinor === null ? "Daily financial results unavailable" : "No losing day" : null}
              icon={<TriangleAlert className="text-error size-4" strokeWidth={2} aria-hidden="true" />}
            />
            <DetailCard
              label="Green Days"
              value={stats.tradedDays === 0||stats.greenDays===null ? "—" : `${stats.greenDays} / ${stats.tradedDays}`}
              note={stats.tradedDays === 0||stats.greenDays===null ? null : `${Math.round((stats.greenDays / stats.tradedDays) * 100)}% of traded days`}
              icon={
                <Ring
                  size={18}
                  thickness={3}
                  share={stats.tradedDays === 0||stats.greenDays===null ? null : stats.greenDays / stats.tradedDays}
                />
              }
            />
            <DetailCard
              label="Avg. Trades/Day"
              value={stats.avgTradesPerDay === null ? "—" : stats.avgTradesPerDay.toFixed(1)}
              note={stats.tradedDays === 0 ? null : `${stats.tradedDays} traded ${stats.tradedDays === 1 ? "day" : "days"}`}
              icon={<BarChart3 className="text-muted size-4" strokeWidth={2} aria-hidden="true" />}
            />
          </section>
        </>
      )}

      {/* ── the months, and the month's own curve ──────────────────────────────── */}
      <section className="grid gap-3.5 xl:grid-cols-2">
        <Panel title="Monthly Performance" note="Last 6 months">
          {history.status === "read" ? (
            <MonthlyBars
              months={recentMonths(month, history.history)}
              selected={month}
              currency={currency}
            />
          ) : (
            <Vacant>
              {history.status === "not-counted"
                ? "This account's trading days have not been counted yet, so there is no monthly history to draw."
                : "Vertsai could not load this account's monthly history right now."}
            </Vacant>
          )}
        </Panel>

        <Panel title="P&L Curve" note={monthLabel}>
          {stats === null ? (
            <Vacant>Withheld: the month could not be read completely.</Vacant>
          ) : stats.tradedDays === 0 ? (
            <Vacant>No trades in {monthLabel}, so there is no curve to draw.</Vacant>
          ) : (
            <PnlCurve points={pnlCurve(stats.days)} daysInMonth={daysIn(month)} currency={currency} />
          )}
        </Panel>
      </section>

      {/* ── the week, the setups, the sides ───────────────────────────────────── */}
      <section className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,3fr)]">
        <Panel title="Performance by Day of Week" bodyStyle={ROW_BODY}>
          {stats === null ? (
            <Vacant>Withheld: the month could not be read completely.</Vacant>
          ) : stats.tradedDays === 0 ? (
            <Vacant>No trades in {monthLabel}.</Vacant>
          ) : (
            <PerformanceByDay days={monthWeekdays(stats.days)} currency={currency} />
          )}
        </Panel>

        <Panel title="Performance by Setup" note="Top 5" bodyStyle={ROW_BODY}>
          {trades === null ? (
            <Vacant>Withheld: the month could not be read completely.</Vacant>
          ) : setupNames === null ? (
            <PerformanceBySetup rows={[]} other={null} currency={currency} unavailable />
          ) : (
            <MonthTopSetups rows={monthSetups(month, trades, setupNames)} monthLabel={monthLabel} currency={currency} />
          )}
        </Panel>

        <Panel title="Long vs Short" className="md:col-span-2 xl:col-span-1" bodyStyle={ROW_BODY}>
          {trades === null ? (
            <Vacant>Withheld: the month could not be read completely.</Vacant>
          ) : (
            <Sides split={sideSplit(month, trades)} />
          )}
        </Panel>
      </section>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────── cards ───── */

function HeadlineCard({
  icon: Icon,
  label,
  value,
  valueTone = "plain",
  delta,
  vs,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  valueTone?: Tone;
  delta: { text: string; direction: number; colored: boolean } | null;
  vs: string;
}) {
  const up = delta !== null && delta.direction > 0;
  const down = delta !== null && delta.direction < 0;
  return (
    <div className={cn(SURFACE, "px-4 py-3.5")}>
      <p className="text-muted flex items-center gap-2 text-small leading-none">
        <span className="bg-accent/10 text-accent flex size-6 items-center justify-center rounded-md">
          <Icon className="size-3.5" strokeWidth={2} aria-hidden="true" />
        </span>
        {label}
      </p>
      <p className={cn("mt-3 text-[1.625rem] leading-none font-semibold tracking-[-0.02em] tabular-nums", toneText(valueTone))}>
        {value}
      </p>
      {/* The change and its reference wrap as two whole units on a narrow card, never word by word. */}
      <p className="text-faint mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.75rem] leading-none tabular-nums">
        {delta === null ? (
          <span className="whitespace-nowrap">— {vs}</span>
        ) : (
          <>
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium whitespace-nowrap",
                !delta.colored || delta.direction === 0 ? "text-muted" : up ? "text-accent" : "text-error",
              )}
            >
              {up ? <ArrowUpRight className="size-3" strokeWidth={2.5} aria-hidden="true" /> : null}
              {down ? <ArrowDownRight className="size-3" strokeWidth={2.5} aria-hidden="true" /> : null}
              {delta.direction === 0 ? "No change" : delta.text}
            </span>
            <span className="whitespace-nowrap">{vs}</span>
          </>
        )}
      </p>
    </div>
  );
}

function DetailCard({
  label,
  value,
  valueClass,
  note,
  icon,
}: {
  label: string;
  value: string;
  valueClass?: string;
  note?: string | null;
  icon: React.ReactNode;
}) {
  return (
    <div className={cn(SURFACE, "flex items-start justify-between gap-2 px-4 py-3")}>
      <div className="min-w-0">
        <p className="text-muted text-small leading-none">{label}</p>
        <p className={cn("mt-2 truncate text-[1.125rem] leading-none font-semibold tabular-nums", valueClass)}>{value}</p>
        {note ? <p className="text-faint mt-1.5 truncate text-[0.75rem] leading-none">{note}</p> : null}
      </div>
      <span className="mt-0.5 shrink-0">{icon}</span>
    </div>
  );
}

function Panel({
  title,
  note,
  className,
  bodyClass,
  bodyStyle,
  children,
}: {
  title: string;
  note?: string;
  className?: string;
  bodyClass?: string;
  bodyStyle?: React.CSSProperties;
  children: React.ReactNode;
}) {
  return (
    <section className={cn(SURFACE, "flex flex-col overflow-hidden", className)}>
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-4 pt-1">
        <h2 className="text-[0.9375rem] leading-none font-semibold tracking-[-0.01em]">{title}</h2>
        {note ? <span className="text-faint text-[0.75rem] leading-none">{note}</span> : null}
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", bodyClass)} style={bodyStyle}>
        {children}
      </div>
    </section>
  );
}

function Vacant({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[8rem] flex-1 items-center justify-center px-6 pb-4">
      <p className="text-faint max-w-[36ch] text-center text-small">{children}</p>
    </div>
  );
}

/* ─────────────────────────────────────────────────────── monthly bars ───── */

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function MonthlyBars({ months, selected, currency }: { months: MonthResult[]; selected: MonthKey; currency: string }) {
  const values = months.flatMap((m) => (m.status === "traded" ? [Math.abs(m.netPnlMinor)] : []));
  const top = niceCeiling(Math.max(0, ...values));

  return (
    <div className="flex flex-col px-4 pt-2 pb-3" style={{ height: `calc(12.5rem + ${CHART_GROWTH})` }}>
      <div className="flex min-h-0 flex-1 gap-2.5">
        <Scale3 top={values.length > 0 ? top : null} currency={currency} />
        <div className="border-line-strong relative min-w-0 flex-1 border-b border-l">
          <span aria-hidden="true" className="border-line-strong absolute inset-x-0 top-0 border-t border-dashed opacity-50" />
          <span aria-hidden="true" className="bg-line-strong absolute inset-x-0 top-1/2 h-px" />
          <div className="divide-line absolute inset-0 flex divide-x">
            {months.map((m, index) => {
              const [year, mm] = m.month.split("-");
              const name = `${MONTH_LONG[Number(mm) - 1]} ${year}`;
              const isSelected = m.month === selected;
              const value = m.status === "traded" ? pnl(m.netPnlMinor, currency) : m.status === "empty" ? "No trades" : "Not counted";
              const share = m.status === "traded" && top > 0 ? Math.min(Math.abs(m.netPnlMinor) / top, 1) : 0;
              const gain = m.status === "traded" && m.netPnlMinor > 0;
              const loss = m.status === "traded" && m.netPnlMinor < 0;
              return (
                <div
                  key={m.month}
                  tabIndex={0}
                  role="img"
                  aria-label={`${name}: ${value}`}
                  className={cn(
                    "group relative flex-1 outline-none transition-colors duration-150 hover:bg-line/40 focus:bg-line/40",
                    isSelected && "bg-accent/[0.06]",
                  )}
                >
                  {m.status !== "traded" ? (
                    <span aria-hidden="true" className="bg-line-strong absolute top-1/2 left-1/2 h-0.5 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full" />
                  ) : gain ? (
                    <span
                      className={cn("absolute inset-x-[22%] bottom-1/2 rounded-t-[2px]", isSelected ? "bg-accent" : "bg-accent/75")}
                      style={{ height: `${Math.max(share * 50, 1.5)}%` }}
                    />
                  ) : loss ? (
                    <span
                      className={cn("absolute inset-x-[22%] top-1/2 rounded-b-[2px]", isSelected ? "bg-error" : "bg-error/75")}
                      style={{ height: `${Math.max(share * 50, 1.5)}%` }}
                    />
                  ) : null}
                  <Tip
                    title={name}
                    value={value}
                    valueClass={gain ? "text-accent" : loss ? "text-error" : "text-faint"}
                    below={gain}
                    edge={index === 0 ? "left" : index === months.length - 1 ? "right" : "center"}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="mt-1.5 flex gap-2.5">
        <span className="w-10 shrink-0" />
        <div className="flex min-w-0 flex-1">
          {months.map((m) => (
            <span
              key={m.month}
              className={cn(
                "flex-1 text-center text-[0.75rem] leading-none",
                m.month === selected ? "text-text font-semibold" : "text-muted",
              )}
            >
              {MONTH_SHORT[Number(m.month.slice(5, 7)) - 1]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The axis for a chart centred on zero: the top, zero, the bottom. */
/* With no traded month there is no scale to claim, so only the zero line is labelled. */
function Scale3({ top, currency }: { top: number | null; currency: string }) {
  return (
    <div className="text-faint relative w-10 shrink-0 text-right text-[0.75rem] leading-none tabular-nums">
      {top !== null && <span className="absolute top-0 right-0 -translate-y-1/2">{compact(top, currency)}</span>}
      <span className="absolute top-1/2 right-0 -translate-y-1/2">{compact(0, currency)}</span>
      {top !== null && <span className="absolute right-0 bottom-0 translate-y-1/2">{compact(-top, currency)}</span>}
    </div>
  );
}

/* ───────────────────────────────────────────────────────────── P&L curve ───── */

const W = 1000;
const H = 200;
/*
 * The plot is 10.5rem tall and a curve tooltip about 3.4rem with its gap, so a point in the
 * top third has no room above it inside the plot; its tooltip opens below instead.
 */
const TIP_ROOM_ABOVE_PCT = 36;

function PnlCurve({ points, daysInMonth, currency }: { points: CurvePoint[]; daysInMonth: number; currency: string }) {
  if (!points.length) return <p role="status" className="text-muted px-5 py-8 text-small">Equity curve unavailable: retained daily financial results contain a gap. No missing result is treated as zero.</p>;
  const values = [0, ...points.map((p) => p.cumulativeMinor)];
  const topRaw = Math.max(...values);
  const bottomRaw = Math.min(...values);
  const step = niceCeiling(Math.max(Math.abs(topRaw), Math.abs(bottomRaw)) / 2 || 1);
  const top = Math.max(step, Math.ceil(topRaw / step) * step);
  const bottom = Math.min(0, Math.floor(bottomRaw / step) * step);
  const ticks: number[] = [];
  for (let v = top; v >= bottom; v -= step) ticks.push(v);

  const span = top - bottom || 1;
  const yOf = (minor: number) => H - ((minor - bottom) / span) * H;
  /* Day 0 is the month's start, where the curve begins at nothing. */
  const xOf = (day: number) => (day / daysInMonth) * W;

  /*
   * Flat at nothing until the first traded day begins: the month made no money before it,
   * and a line sloping from day one would draw losses on days nobody traded.
   */
  const first = points[0]!;
  const path = [
    `M0,${yOf(0).toFixed(1)}`,
    `H${xOf(first.day - 1).toFixed(1)}`,
    ...points.map((p) => `L${xOf(p.day).toFixed(1)},${yOf(p.cumulativeMinor).toFixed(1)}`),
  ].join(" ");
  const last = points[points.length - 1]!;
  const area = `${path} L${xOf(last.day).toFixed(1)},${yOf(0).toFixed(1)} Z`;
  const dayTicks = [1, 5, 10, 15, 20, 25, daysInMonth].filter((d, i, all) => d <= daysInMonth && all.indexOf(d) === i && !(d !== daysInMonth && daysInMonth - d < 3));

  return (
    <div className="relative mx-4 mt-2 mb-7 ml-[3.75rem]" style={{ height: `calc(10.5rem + ${CHART_GROWTH})` }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id="calendar-pnl-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <line key={t} x1={0} x2={W} y1={yOf(t)} y2={yOf(t)} className="stroke-line-strong opacity-45" strokeDasharray="2 5" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <line x1={0} x2={W} y1={yOf(0)} y2={yOf(0)} className="stroke-line-strong" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <line x1={0} x2={W} y1={H} y2={H} className="stroke-line-strong" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <path d={area} fill="url(#calendar-pnl-fill)" />
        <path d={path} fill="none" stroke="var(--color-accent-light)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>

      {/* The axis, the dates, and one focusable point per traded day, in the page's own type. */}
      {ticks.map((t) => (
        <span
          key={t}
          aria-hidden="true"
          className="text-faint absolute right-full mr-2.5 text-[0.75rem] leading-none whitespace-nowrap tabular-nums"
          style={{ top: `${(yOf(t) / H) * 100}%`, transform: "translateY(-50%)" }}
        >
          {compact(t, currency)}
        </span>
      ))}
      {dayTicks.map((d) => (
        <span
          key={d}
          aria-hidden="true"
          className="text-faint absolute top-full mt-2 text-[0.75rem] leading-none"
          style={{ left: `${(xOf(d) / W) * 100}%`, transform: d === daysInMonth ? "translateX(-100%)" : "translateX(-50%)" }}
        >
          {d}
        </span>
      ))}

      {points.map((p, index) => {
        const leftPct = (xOf(p.day) / W) * 100;
        const topPct = (yOf(p.cumulativeMinor) / H) * 100;
        const isLast = index === points.length - 1;
        /*
         * Where the tooltip goes, decided from the point's place in the plot: above it while
         * the plot has room for the whole tooltip there, below it otherwise; and toward the
         * middle near either side. It never overlaps its own point, and stays in the card.
         */
        const below = topPct < TIP_ROOM_ABOVE_PCT;
        return (
          <div
            key={p.tradingDay}
            tabIndex={0}
            role="img"
            aria-label={`${shortDate(p.tradingDay)}: ${pnl(p.dayNetMinor, currency)} on the day, ${pnl(p.cumulativeMinor, currency)} for the month`}
            /* Raised while inspected, so its tooltip is above later points and the final figure. */
            className="group absolute size-5 -translate-x-1/2 -translate-y-1/2 outline-none hover:z-20 focus:z-20"
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
          >
            <span
              aria-hidden="true"
              className={cn(
                "border-accent-light bg-surface absolute top-1/2 left-1/2 block -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-transform duration-150",
                isLast ? "size-3" : "size-2",
                "group-hover:scale-125 group-focus:scale-125",
              )}
            />
            <span
              aria-hidden="true"
              className={cn(
                "border-line-strong bg-surface-raised pointer-events-none absolute z-10 rounded-md border px-2 py-1 whitespace-nowrap",
                below ? "top-full mt-1.5" : "bottom-full mb-1.5",
                "shadow-[0_8px_20px_-8px_rgb(0_0_0/0.5)] opacity-0 transition-opacity duration-150 motion-reduce:transition-none",
                "group-hover:opacity-100 group-focus:opacity-100",
                leftPct < 20 ? "left-0" : leftPct > 80 ? "right-0" : "left-1/2 -translate-x-1/2",
              )}
            >
              <span className="text-muted block text-[0.6875rem] leading-none">{shortDate(p.tradingDay)}</span>
              <span className={cn("mt-0.5 block text-small leading-none font-semibold tabular-nums", toneText(tone(p.cumulativeMinor)))}>
                {pnl(p.cumulativeMinor, currency)}
              </span>
              <span className="text-faint mt-0.5 block text-[0.6875rem] leading-none tabular-nums">
                {pnl(p.dayNetMinor, currency)} on the day
              </span>
            </span>
          </div>
        );
      })}

      {/* The month's figure, pinned beside its last point. */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -translate-y-[160%] rounded-md border px-2 py-0.5 text-[0.75rem] leading-tight font-semibold whitespace-nowrap tabular-nums",
          last.cumulativeMinor >= 0 ? "border-accent/50 bg-accent/10 text-accent" : "border-error/50 bg-error/10 text-error",
        )}
        style={{
          top: `${(yOf(last.cumulativeMinor) / H) * 100}%`,
          ...((xOf(last.day) / W) * 100 > 70
            ? { right: `${100 - (xOf(last.day) / W) * 100}%` }
            : { left: `${(xOf(last.day) / W) * 100}%` }),
        }}
      >
        {pnl(last.cumulativeMinor, currency)}
      </span>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────── setups ───── */

function MonthTopSetups({ rows, monthLabel, currency }: { rows: SetupResult[]; monthLabel: string; currency: string }) {
  if (rows.length === 0) return <Vacant>No trades in {monthLabel} carry a setup.</Vacant>;
  /* This panel's top five by signed net P&L — the same selection Account Detail shows. */
  return <PerformanceBySetup rows={topSetups(rows)} other={null} currency={currency} unavailable={false} />;
}

/* ────────────────────────────────────────────────────────── long vs short ───── */

function Sides({ split }: { split: { long: number; short: number; other: number; total: number } }) {
  if (split.total === 0) return <Vacant>No trades this month.</Vacant>;
  const pct = (n: number) => Math.round((n / split.total) * 100);
  /* The drawing's own units; the donut is sized on screen by DONUT, below. */
  const size = 96;
  const thickness = 12;
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const longDash = circumference * (split.long / split.total);
  const shortDash = circumference * (split.short / split.total);

  return (
    <div className="flex flex-1 items-center justify-center gap-6 px-4 pb-3 min-[2200px]:gap-10">
      <div className="relative shrink-0" style={{ width: DONUT, height: DONUT }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={thickness} className="stroke-line-strong" />
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={thickness} className="stroke-accent" strokeDasharray={`${longDash} ${circumference}`} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={thickness}
            stroke="var(--calendar-flat)"
            strokeDasharray={`${shortDash} ${circumference}`}
            strokeDashoffset={-longDash}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[1.125rem] leading-none font-semibold tabular-nums min-[2200px]:text-[1.5rem]">{split.total}</span>
          <span className="text-muted mt-1 text-[0.75rem] leading-none min-[2200px]:text-small">{split.total === 1 ? "Trade" : "Trades"}</span>
        </div>
      </div>
      <dl className="space-y-3 text-small leading-none min-[2200px]:space-y-4 min-[2200px]:text-body">
        <Side color="var(--color-accent)" term="Long" value={`${split.long} (${pct(split.long)}%)`} />
        <Side color="var(--calendar-flat)" term="Short" value={`${split.short} (${pct(split.short)}%)`} />
        {split.other > 0 ? <Side color="var(--color-line-strong)" term="Unclassified" value={`${split.other} (${pct(split.other)}%)`} /> : null}
      </dl>
    </div>
  );
}

function Side({ color, term, value }: { color: string; term: string; value: string }) {
  return (
    <div className="grid grid-cols-[0.625rem_auto] items-center gap-x-2 gap-y-1.5">
      <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: color }} />
      <dt className="text-muted">{term}</dt>
      <dd className="col-start-2 whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────── shared ───── */

function Tip({
  title,
  value,
  valueClass,
  below,
  edge,
}: {
  title: string;
  value: string;
  valueClass: string;
  below: boolean;
  edge: "left" | "center" | "right";
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "border-line-strong bg-surface-raised pointer-events-none absolute z-10 rounded-md border px-2 py-1 whitespace-nowrap",
        "shadow-[0_8px_20px_-8px_rgb(0_0_0/0.5)] opacity-0 transition-opacity duration-150 motion-reduce:transition-none",
        "group-hover:opacity-100 group-focus:opacity-100",
        below ? "top-[calc(50%+0.1875rem)]" : "bottom-[calc(50%+0.1875rem)]",
        edge === "left" ? "left-1" : edge === "right" ? "right-1" : "left-1/2 -translate-x-1/2",
      )}
    >
      <span className="text-muted block text-[0.6875rem] leading-none">{title}</span>
      <span className={cn("mt-0.5 block text-small leading-none font-semibold tabular-nums", valueClass)}>{value}</span>
    </span>
  );
}

function shortDate(tradingDay: string): string {
  const [, month, day] = tradingDay.split("-");
  return `${MONTH_SHORT[Number(month) - 1]} ${Number(day)}`;
}

function daysIn(month: MonthKey): number {
  const [year, mm] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, mm!, 0)).getUTCDate();
}

/** The smallest ruler figure (1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × a power of ten) that holds the value. */
function niceCeiling(minor: number): number {
  const major = Math.abs(minor) / 100;
  if (major === 0) return 100;
  const power = 10 ** Math.floor(Math.log10(major));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((candidate) => candidate * power >= major) ?? 10;
  return Math.round(step * power * 100);
}

/** An axis figure, rounded to thousands where it is one. A label on a ruler, never a statement of a result. */
function compact(minor: number, currency: string): string {
  const major = minor / 100;
  const sign = major < 0 ? "-" : "";
  const size = Math.abs(major);
  const symbol = formatPnl({ minor: 0, currency }).replace(/[0-9.,+\-\s]/g, "");
  if (size >= 1000) return `${sign}${symbol}${Math.round(size / 100) / 10}K`;
  return `${sign}${symbol}${Math.round(size)}`;
}
