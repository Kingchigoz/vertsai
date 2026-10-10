import type { AccountDayTotals } from "./account-days.ts";
import type { EvaluationRules } from "./evaluation-rules.ts";
import { calendarWeek } from "./trading-day.ts";

/**
 * The deeper reading of an account, derived and never invented.
 *
 * ─── What this module is allowed to do ─────────────────────────────────────────────
 *
 * Re-shape figures Vertsai already holds. A trading day's net result, its trade count, the
 * account's own rules and its opening balance are the whole of the input; everything below
 * is arithmetic over those. Nothing here reaches for a price, a benchmark or a model, and
 * nothing estimates: where the inputs cannot answer a question the function says so rather
 * than returning a number that looks like an answer.
 *
 * ─── Why it is separate from performance.ts ───────────────────────────────────────
 *
 * That module owns what an account is worth — balance, net P&L, win rate, target progress —
 * and both views read it. This one owns the distributions Pro draws on top: which weekdays
 * the account makes its money on, how the wins and losses divide, which setups carry it.
 * Splitting them keeps the second view from quietly growing a second opinion about the
 * first view's numbers, which is the failure worth designing against: Simple and Pro must
 * never be able to disagree about the balance.
 */

/** A day as this module needs it: what it made, and how many trades made it. */
export interface AnalyticsDay extends AccountDayTotals {
  tradingDay: string;
}

/* ── the trading week ──────────────────────────────────────────────────────────── */

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface WeekdayResult {
  day: Weekday;
  netPnlMinor: number|null;
  trades: number;
  /** True where the account has never traded that weekday, which is not a nought result. */
  untraded: boolean;
}

/**
 * Which days of the week the account actually makes its money on.
 *
 * A weekday the trader has never traded is reported as untraded rather than as a flat day.
 * They are different facts and the bar chart draws them differently — a missing bar says
 * "never", a zero-height bar would say "tried, and broke even".
 *
 * The weekday comes from the trading day's own date, read as a civil date rather than an
 * instant. A trading day is already the account's own calendar day in the account's own
 * timezone; handing it to Date() and asking the server what day that was would re-read it
 * in UTC, which turns a Monday in Edmonton into the Sunday before it.
 */
export function weekdayPerformance(days: readonly AnalyticsDay[]): WeekdayResult[] {
  const buckets = new Map<Weekday, { netPnlMinor: number|null; trades: number; seen: boolean }>(
    WEEKDAYS.map((day) => [day, { netPnlMinor: 0, trades: 0, seen: false }]),
  );

  for (const day of days) {
    const weekday = weekdayOf(day.tradingDay);
    if (!weekday) continue;
    const bucket = buckets.get(weekday)!;
    bucket.netPnlMinor=bucket.netPnlMinor===null||day.netPnlMinor===null?null:bucket.netPnlMinor+day.netPnlMinor;
    bucket.trades += day.trades;
    /* A rollup exists for this day, so it was traded even if it came out flat. */
    bucket.seen = true;
  }

  return WEEKDAYS.map((day) => {
    const bucket = buckets.get(day)!;
    return {
      day,
      netPnlMinor: bucket.netPnlMinor,
      trades: bucket.trades,
      untraded: !bucket.seen,
    };
  });
}

/** Sakamoto's algorithm, over the civil date the trading day already is. */
function weekdayOf(tradingDay: string): Weekday | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tradingDay);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const offsets = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = month < 3 ? year - 1 : year;
  const sunday = (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + offsets[month - 1]! + day) % 7;

  /* Sakamoto counts from Sunday; the trading week is read from Monday. */
  return WEEKDAYS[(sunday + 6) % 7]!;
}

/**
 * Trades recorded in the ISO week the given day falls in.
 *
 * The figure beside the trade count in Pro. It is a count of what happened this week, not a
 * target and not a pace — there is no quota anywhere in this product, and a trader who took
 * none this week is told nought rather than shown a shortfall.
 */
export function tradesInWeekOf(days: readonly AnalyticsDay[], tradingDay: string): number | null {
  const week = calendarWeek(tradingDay);
  if (!week) return null;
  return days
    .filter((day) => calendarWeek(day.tradingDay) === week)
    .reduce((total, day) => total + day.trades, 0);
}

/* ── the shape of the recent past ──────────────────────────────────────────────── */

/**
 * The running total behind the net-P&L card's sparkline.
 *
 * The same arithmetic the equity curve does, kept here because the card draws only a shape
 * and needs no dates, no scale and no opening balance — a spark that started at the account
 * opening would be a second, disagreeing equity curve in a box an inch wide.
 */
export function cumulativeSeries(days: readonly AnalyticsDay[]): number[] {
  let running = 0;
  const series:number[]=[];
  for(const day of days){if(day.netPnlMinor===null)break;running+=day.netPnlMinor;if(!Number.isSafeInteger(running))break;series.push(running);}
  return series;
}

/* ── profit factor ─────────────────────────────────────────────────────────────── */

export type ProfitFactor =
  | { status: "available"; value: number; grossProfitMinor: number; grossLossMinor: number }
  | { status: "no-losses"; grossProfitMinor: number }
  | { status: "no-trades" }
  | { status: "unavailable" };

/**
 * Gross profit over gross loss.
 *
 * ─── Why the states are not collapsed ─────────────────────────────────────────────
 *
 * An account with winners and no losers has no profit factor: the division has no answer,
 * and "infinite" is a claim about a denominator that does not exist. An account with no
 * trades has not failed to have one. A reader that could not be reached has told us nothing
 * at all. Each of those is drawn differently by Pro, and returning 0 for any of them would
 * be the one thing none of them means.
 *
 * Gross loss arrives as a positive magnitude. Both figures are sums over the canonical
 * per-trade net result, so this agrees with net P&L by construction.
 */
export function profitFactor(input: {
  grossProfitMinor: number|null;
  grossLossMinor: number|null;
  trades: number;
}): ProfitFactor {
  const { grossProfitMinor, grossLossMinor, trades } = input;
  if (trades === 0) return { status: "no-trades" };
  if (grossProfitMinor===null || grossLossMinor===null || !Number.isFinite(grossProfitMinor) || !Number.isFinite(grossLossMinor)) {
    return { status: "unavailable" };
  }
  if (grossLossMinor <= 0) return { status: "no-losses", grossProfitMinor };
  return {
    status: "available",
    value: grossProfitMinor / grossLossMinor,
    grossProfitMinor,
    grossLossMinor,
  };
}

/** Two decimals, the convention every prop firm states it in. */
export function formatProfitFactor(factor: ProfitFactor): string {
  return factor.status === "available" ? factor.value.toFixed(2) : "—";
}

/* ── setups ────────────────────────────────────────────────────────────────────── */

export interface SetupResult {
  setupId: string;
  name: string;
  netPnlMinor: number | null;
  trades: number;
}

/**
 * The setups that carried the account, and the rest gathered up.
 *
 * Ranked by how much money moved rather than by how much was made, so the setup losing the
 * most is as visible as the one winning the most — a trader looking at this is usually
 * looking for the leak. Everything past the cut is summed into one row rather than dropped,
 * because a chart that silently omits losing setups flatters the account.
 */
export function rankSetups(
  rows: readonly SetupResult[],
  limit: number,
): { shown: SetupResult[]; other: SetupResult | null } {
  if (rows.some(row => row.trades > 0 && row.netPnlMinor === null)) return {shown:[],other:null};
  const traded = rows.filter((row) => row.trades > 0);
  const ordered = [...traded].sort(
    (a, b) => Math.abs(b.netPnlMinor!) - Math.abs(a.netPnlMinor!) || a.name.localeCompare(b.name),
  );
  if (ordered.length <= limit) return { shown: ordered, other: null };

  const shown = ordered.slice(0, limit);
  const rest = ordered.slice(limit);
  return {
    shown,
    other: {
      setupId: "__other",
      name: "Other",
      netPnlMinor: rest.reduce((total, row) => total + row.netPnlMinor!, 0),
      trades: rest.reduce((total, row) => total + row.trades, 0),
    },
  };
}

/**
 * The widest bar in a set, so a row can be drawn as a share of it.
 *
 * Magnitude, not value: a losing setup and a winning setup of the same size get bars of the
 * same length pointing in opposite directions, which is what makes them comparable.
 */
export function widestMagnitude(values: readonly number[]): number {
  return values.reduce((widest, value) => Math.max(widest, Math.abs(value)), 0);
}

/* ── the lines a firm draws across the chart ───────────────────────────────────── */

export interface RuleLevel {
  key: "target" | "daily" | "max";
  label: string;
  /** The account value the rule sits at, in the curve's own units. */
  valueMinor: number;
  tone: "accent" | "caution" | "error";
}

/**
 * The firm's rules as levels on the equity chart.
 *
 * Each is expressed in the same units as the curve it is drawn over — a balance where the
 * account has an opening balance, and a cumulative result where it does not — so the line
 * lands where the rule actually is rather than where a second scale would put it.
 *
 * The daily loss limit is deliberately included. Drawn as a level beneath the opening it is
 * a true statement — this is the balance one day's limit sits at — and it makes no claim
 * about intraday equity, which is the thing Vertsai cannot see and must not imply.
 *
 * Rules the account does not have produce no line. Nothing here invents a rule, and a cash
 * account with no firm behind it gets an empty list.
 */
export function ruleLevels(
  rules: EvaluationRules | null,
  openingMinor: number | null,
): RuleLevel[] {
  if (!rules) return [];
  /* Without an opening, the curve is a cumulative result and every level is read from nought. */
  const base = openingMinor ?? 0;
  const levels: RuleLevel[] = [];

  if (rules.profitTargetMinor != null && rules.profitTargetMinor > 0) {
    levels.push({
      key: "target",
      label: "Profit Target",
      valueMinor: base + rules.profitTargetMinor,
      tone: "accent",
    });
  }
  /*
   * Ordered as the chart reads them — target, then the two floors, worst last — rather than
   * as the rules panel lists them. The panel is a checklist; this is a key to four lines
   * stacked down a frame, and a key out of the order of the thing it describes is furniture.
   */
  if (rules.maxLossMinor != null && rules.maxLossMinor > 0) {
    levels.push({
      key: "max",
      label: "Max Loss",
      valueMinor: base - rules.maxLossMinor,
      tone: "error",
    });
  }
  if (rules.dailyLossLimitMinor != null && rules.dailyLossLimitMinor > 0) {
    levels.push({
      key: "daily",
      label: "Daily Loss Limit",
      valueMinor: base - rules.dailyLossLimitMinor,
      tone: "caution",
    });
  }
  return levels;
}

/* ── the chart's own scale ─────────────────────────────────────────────────────── */

/**
 * A scale that holds the curve and every rule line, on round numbers.
 *
 * Pro's chart has an axis, which Simple's does not, and an axis that reads $49,483.71 is an
 * axis nobody reads. The span is widened to a round step and padded, so gridlines land on
 * figures a trader recognises and the curve never touches the frame.
 *
 * The rule levels are included in the span on purpose: a profit target above the top of the
 * chart would be drawn at the ceiling and read as nearly reached.
 */
export function niceScale(
  values: readonly number[],
  steps = 5,
): { min: number; max: number; ticks: number[] } | null {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length === 0) return null;

  let low = Math.min(...finite);
  let high = Math.max(...finite);
  if (low === high) {
    /* One value, or a flat account: give it room on both sides rather than a zero span. */
    const pad = Math.max(Math.abs(low) * 0.1, 100);
    low -= pad;
    high += pad;
  } else {
    /*
     * A little air before rounding, so the extreme never lands on the frame.
     *
     * Without it a profit target that happens to be the highest thing on the chart is drawn
     * along the top edge, where it reads as a ceiling the account is already touching rather
     * than a line some way above it. The same at the bottom for a maximum loss.
     */
    const air = (high - low) * 0.08;
    low -= air;
    high += air;
  }

  const step = niceStep((high - low) / steps);
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;

  const ticks: number[] = [];
  for (let tick = min; tick <= max + step / 2; tick += step) ticks.push(Math.round(tick));
  return { min, max, ticks };
}

/** 1, 2 or 5 times a power of ten — the steps an axis is read in. */
function niceStep(rough: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(Math.abs(rough) || 1));
  const normalised = Math.abs(rough) / magnitude;
  const factor = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10;
  return factor * magnitude;
}
