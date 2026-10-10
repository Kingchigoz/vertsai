import { coverageFromCounts, unavailableCoverage, tradeFinancialCoverage, type FinancialCoverage } from "./financial-coverage.ts";
import type { FinancialGroupRecord } from "./financial-knowledge.ts";
import { isTradingDay } from "./trading-day.ts";
import { addMoney, money } from "./money.ts";
import type { Trade } from "./trades.ts";

/**
 * The calendar's own arithmetic: months, grids, and what a day of trading came to.
 *
 * ─── The one date rule this file exists to protect ─────────────────────────────────
 *
 * A Vertsai calendar day is a *trading day*, never a UTC date and never the browser's
 * local date. Every trade already carries `tradingDay`, computed once at write time from
 * the account's own IANA timezone and its day boundary — that is what puts a Sunday
 * evening futures fill on Monday's session, and it is the only definition the product
 * has. Nothing here recomputes it. This module groups by the string the trade already
 * stores, so a trade can never appear on one day in Trades and a different day here.
 *
 * The grid is built from civil date arithmetic through Date.UTC for the same reason
 * trading-day.ts uses it: a day is not always 24 hours long, and stepping a calendar by
 * adding milliseconds is wrong twice a year. Date.UTC never observes daylight saving, so
 * used purely as civil arithmetic — year, month, day in, year, month, day out — it is
 * exact. No value produced here is ever treated as an instant.
 *
 * ─── And the one money rule ────────────────────────────────────────────────────────
 *
 * Every figure is a minor-unit integer in a single account's currency. Nothing in this
 * file adds money from two accounts, because performance.ts already established that the
 * product never does: addMoney refuses a currency mismatch outright. The calendar is
 * therefore scoped to one account at a time, and these totals inherit that scope rather
 * than re-deciding it.
 */

const MONTH = /^\d{4}-\d{2}$/u;

/** A month, as "YYYY-MM". The calendar's unit of navigation. */
export type MonthKey = string;

export function isMonthKey(value: unknown): value is MonthKey {
  if (typeof value !== "string" || !MONTH.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  return year >= 100 && month >= 1 && month <= 12;
}

/** The month a trading day belongs to. */
export function monthOf(tradingDay: string): MonthKey | null {
  return isTradingDay(tradingDay) ? tradingDay.slice(0, 7) : null;
}

function parts(month: MonthKey): { year: number; month: number } {
  return { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) };
}

function isoDate(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

/** Moves a month forward or back. Civil arithmetic; Date.UTC normalises the overflow. */
export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  if (!isMonthKey(month) || !Number.isInteger(delta)) return month;
  const { year, month: index } = parts(month);
  return isoDate(year, index + delta, 1).slice(0, 7);
}

/** The inclusive trading-day bounds of a month, for a repository query. */
export function monthBounds(month: MonthKey): { from: string; to: string } | null {
  if (!isMonthKey(month)) return null;
  const { year, month: index } = parts(month);
  /* Day 0 of the next month is the last day of this one, whatever its length. */
  return { from: isoDate(year, index, 1), to: isoDate(year, index + 1, 0) };
}

/* ─────────────────────────────────────────────────────────────── the grid ───── */

export interface CalendarCell {
  /** The trading-day key this cell stands for, "YYYY-MM-DD". */
  tradingDay: string;
  /** Day of the month, for display. */
  day: number;
  /** False for the leading and trailing days borrowed from the neighbouring months. */
  inMonth: boolean;
}

/**
 * The month as weeks of seven days, Sunday first.
 *
 * Always whole weeks, so the grid is rectangular and the header row means the same thing
 * in every column. The borrowed days at each end are real dates rather than blanks, so
 * selecting one can navigate to the correct neighbouring month rather than landing on a
 * placeholder with no calendar identity.
 */
export function monthGrid(month: MonthKey): CalendarCell[][] {
  if (!isMonthKey(month)) return [];
  const { year, month: index } = parts(month);

  const first = new Date(`${isoDate(year, index, 1)}T00:00:00Z`);
  const lead = first.getUTCDay(); // 0 = Sunday
  const start = new Date(first.getTime());
  start.setUTCDate(start.getUTCDate() - lead);

  const bounds = monthBounds(month) as { from: string; to: string };
  const daysInMonth = Number(bounds.to.slice(8, 10));

  /*
   * Exactly the rows the month needs: the days it has, plus the blanks its first weekday
   * pushes it along by, divided into weeks. Computed rather than built-then-trimmed, so a
   * February that starts on a Sunday yields four rows and never a fifth row of March.
   */
  const rows = Math.ceil((lead + daysInMonth) / 7);

  const weeks: CalendarCell[][] = [];
  const cursor = new Date(start.getTime());

  for (let week = 0; week < rows; week += 1) {
    const row: CalendarCell[] = [];
    for (let slot = 0; slot < 7; slot += 1) {
      const tradingDay = cursor.toISOString().slice(0, 10);
      row.push({
        tradingDay,
        day: cursor.getUTCDate(),
        inMonth: tradingDay.slice(0, 7) === month,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push(row);
  }

  return weeks;
}

export interface CalendarTradeRange {
  from: string;
  to: string;
}

export interface CalendarTradeRanges {
  /** The protected primary read. Its 8,000-trade budget belongs to this range alone. */
  month: CalendarTradeRange;
  /** Borrowed dates before the first of the month, needed only by the first weekly row. */
  leadingEdge: CalendarTradeRange | null;
  /** Borrowed dates after the last of the month, needed only by the final weekly row. */
  trailingEdge: CalendarTradeRange | null;
}

/**
 * The three disjoint ranges needed to render a month and its whole-row weekly summaries.
 *
 * Keeping the month separate is a correctness boundary, not just a query optimisation:
 * neighboring dates must not consume the displayed month's paging allowance or enter its
 * totals. The two edges contain at most the borrowed cells the grid actually draws.
 */
export function calendarTradeRanges(month: MonthKey): CalendarTradeRanges | null {
  const bounds = monthBounds(month);
  if (!bounds) return null;

  const cells = monthGrid(month).flat();
  const leading = cells.filter((cell) => cell.tradingDay < bounds.from);
  const trailing = cells.filter((cell) => cell.tradingDay > bounds.to);

  return {
    month: bounds,
    leadingEdge:
      leading.length > 0
        ? { from: leading[0].tradingDay, to: leading.at(-1)!.tradingDay }
        : null,
    trailingEdge:
      trailing.length > 0
        ? { from: trailing[0].tradingDay, to: trailing.at(-1)!.tradingDay }
        : null,
  };
}

/* ──────────────────────────────────────────────────────── what a day came to ───── */

export interface DayAggregate {
  coverage?:FinancialCoverage;
  individualOutcomesComplete?:boolean;
  tradingDay: string;
  /** The one account currency represented by this aggregate. */
  currency: string;
  /** Minor units of the account's currency. Canonical: summed from Trade.netPnlMinor. */
  netPnlMinor: number | null;
  trades: number;
  winning: number;
  losing: number;
  /** Trades still open on this day. Their canonical realised result remains included. */
  open: number;
  /**
   * What the winners made and what the losers cost, kept apart.
   *
   * Net P&L is their difference and is already above; profit factor needs them separately.
   * Both are sums over the same canonical `Trade.netPnlMinor` this file groups by — the
   * same rule account analytics applies — so they cannot disagree with the net beside them.
   * Gross loss is a positive magnitude, because every caller wants the size of the hole
   * rather than its sign.
   */
  grossProfitMinor: number | null;
  grossLossMinor: number | null;
}

export type DayOutcome = "profit" | "loss" | "scratch";

/**
 * Whether a day made money.
 *
 * Exactly zero is its own outcome rather than a loss. A day that netted nothing is a real
 * result a trader recognises, and colouring it red would be a lie about what happened.
 */
export function dayOutcome(netPnlMinor: number|null): DayOutcome|"unavailable" {
  if(netPnlMinor===null)return "unavailable";
  if (netPnlMinor > 0) return "profit";
  if (netPnlMinor < 0) return "loss";
  return "scratch";
}

/**
 * Groups trades onto their own trading days.
 *
 * ─── Why open trades still contribute their canonical result ──────────────────────
 *
 * `netPnlMinor` never contains mark-to-market P&L. On an open Trade it contains only what
 * the executions have already realised, less fees incurred so far. A partially closed
 * position can therefore have a real realised result while its status is still open, and
 * a newly opened position can already have fees. Account Performance consumes that same
 * canonical number; Calendar must not invent a second definition by throwing it away.
 */
export function aggregateDays(trades: readonly Trade[], options:{groups?:ReadonlyMap<string,FinancialGroupRecord>;dataComplete?:boolean;groupReadUnavailable?:boolean}={}): Map<string, DayAggregate> {
  const buckets=new Map<string,Trade[]>();
  for(const trade of trades){if(!isTradingDay(trade.tradingDay))continue;const list=buckets.get(trade.tradingDay)??[];list.push(trade);buckets.set(trade.tradingDay,list);}
  const days=new Map<string,DayAggregate>();
  for(const [tradingDay,list] of buckets){
    const currency=list[0].currency;
    let net=0,winning=0,losing=0,grossProfit=0,grossLoss=0,open=0;
    for(const t of list){
      if(t.netPnlMinor!==null){net=addMoney(money(net,currency),money(t.netPnlMinor,t.currency)).minor;if(t.netPnlMinor>0)grossProfit+=t.netPnlMinor;else if(t.netPnlMinor<0)grossLoss+=Math.abs(t.netPnlMinor);}
      if(t.status==="open")open++;else if(t.netPnlMinor!==null){if(t.netPnlMinor>0)winning++;else if(t.netPnlMinor<0)losing++;}
    }
    const financial=list.some(t=>!!t.financial),outcomesComplete=list.every(t=>t.netPnlMinor!==null);
    const coverage=financial?tradeFinancialCoverage(list,{currency,accountId:list[0].accountId,dataComplete:options.dataComplete??true,scope:"day",day:tradingDay,groups:options.groups,groupReadUnavailable:options.groupReadUnavailable}):null;
    days.set(tradingDay,{tradingDay,currency,netPnlMinor:coverage?coverage.totalMinor:net,trades:list.length,winning,losing,open,grossProfitMinor:outcomesComplete?grossProfit:null,grossLossMinor:outcomesComplete?grossLoss:null,...(coverage?{coverage,individualOutcomesComplete:outcomesComplete}:{})});
  }
  return days;
}

/** The month's own totals, from the days it contains. */
export interface MonthTotals {
  coverage?:FinancialCoverage;
  individualOutcomesComplete?:boolean;
  netPnlMinor: number | null;
  trades: number;
  tradedDays: number;
  winning: number;
  losing: number;
  grossProfitMinor: number | null;
  grossLossMinor: number | null;
}

export function monthTotals(
  month: MonthKey,
  days: ReadonlyMap<string, DayAggregate>,
): MonthTotals {
  const totals: MonthTotals = {
    netPnlMinor: 0,
    trades: 0,
    tradedDays: 0,
    winning: 0,
    losing: 0,
    grossProfitMinor: 0,
    grossLossMinor: 0,
  };
  let currency: string | null = null;

  for (const day of days.values()) {
    if (day.tradingDay.slice(0, 7) !== month) continue;
    currency ??= day.currency;
    totals.netPnlMinor = totals.netPnlMinor===null || day.netPnlMinor===null ? null : addMoney(money(totals.netPnlMinor,currency),money(day.netPnlMinor,day.currency)).minor;
    if(day.individualOutcomesComplete===false)totals.individualOutcomesComplete=false;
    totals.trades += day.trades;
    totals.winning += day.winning;
    totals.losing += day.losing;
    totals.grossProfitMinor = totals.grossProfitMinor===null || day.grossProfitMinor===null ? null : totals.grossProfitMinor+day.grossProfitMinor;
    totals.grossLossMinor = totals.grossLossMinor===null || day.grossLossMinor===null ? null : totals.grossLossMinor+day.grossLossMinor;
    totals.tradedDays += 1;
  }

  const scoped=[...days.values()].filter(day=>day.tradingDay.slice(0,7)===month);
  if(scoped.some(day=>!!day.coverage)) {
    const currency=scoped[0]?.currency??"USD";
    if(scoped.some(day=>day.coverage?.knownSubtotalMinor===null))totals.coverage=unavailableCoverage(currency,"read-unavailable",totals.trades);
    else totals.coverage=coverageFromCounts({currency,totalTrades:totals.trades,knownIndividualTrades:scoped.reduce((n,d)=>n+(d.coverage?.knownIndividualTrades??d.trades),0),groupCoveredTrades:scoped.reduce((n,d)=>n+(d.coverage?.groupCoveredTrades??0),0),groupCount:scoped.reduce((n,d)=>n+(d.coverage?.groupCount??0),0),individualSubtotal:scoped.reduce((n,d)=>n+(d.coverage?d.coverage.knownSubtotalMinor!:d.netPnlMinor!),0),groupSubtotal:0,dataComplete:scoped.every(d=>d.coverage?.dataComplete!==false)});
    totals.netPnlMinor=totals.coverage.totalMinor;
  }
  return totals;
}

/* ─────────────────────────────────────────────────────────────── weeks ───── */

/** One row of the month's grid, and what it came to. */
export interface WeekSummary {
  /** 1-based, counting the rows of the displayed month. */
  index: number;
  /** Civil dates, inclusive. The row's own first and last cell. */
  from: string;
  to: string;
  netPnlMinor: number | null;
  trades: number;
  /** Days in this row that have any trade on them. */
  tradedDays: number;
}

function emptyWeekSummary(row: readonly CalendarCell[], index: number): WeekSummary {
  return {
    index: index + 1,
    from: row[0]?.tradingDay ?? "",
    to: row.at(-1)?.tradingDay ?? "",
    netPnlMinor: 0,
    trades: 0,
    tradedDays: 0,
  };
}

function summarizeWeek(
  row: readonly CalendarCell[],
  index: number,
  days: ReadonlyMap<string, DayAggregate>,
): WeekSummary {
  const week = emptyWeekSummary(row, index);
  let currency: string | null = null;

  for (const cell of row) {
    const day = days.get(cell.tradingDay);
    if (!day) continue;
    currency ??= day.currency;
    week.netPnlMinor = week.netPnlMinor===null || day.netPnlMinor===null ? null : addMoney(money(week.netPnlMinor,currency),money(day.netPnlMinor,day.currency)).minor;
    week.trades += day.trades;
    week.tradedDays += 1;
  }

  return week;
}

/**
 * The month's weeks, as the calendar actually draws them.
 *
 * ─── Why the rows come from monthGrid and not from arithmetic ──────────────────────
 *
 * Because the trader is reading them off the grid. A week here is a row up there — same
 * first cell, same last cell, including the neighbouring month's days that fill the ends.
 * Computing "weeks" separately would be a second definition of where a week starts, and
 * the two would disagree the first time one of them was changed.
 *
 * The first and last rows reach into the neighbouring month, so their summaries also
 * require the borrowed leading/trailing dates. Those edge slices remain separate from the
 * displayed month so they cannot affect its totals or consume its paging allowance.
 *
 * The money is summed through addMoney, so a row mixing two currencies throws rather than
 * quietly adding them — the same rule the month totals are held to.
 */
export function weekSummaries(
  month: MonthKey,
  days: ReadonlyMap<string, DayAggregate>,
): WeekSummary[] {
  return monthGrid(month).map((row, index) => summarizeWeek(row, index, days));
}

export type CalendarTradeSlice =
  | { status: "complete"; trades: readonly Trade[]; groups?:ReadonlyMap<string,FinancialGroupRecord>; groupReadUnavailable?:boolean }
  | { status: "unavailable" };

export interface CalendarTradeSlices {
  month: CalendarTradeSlice;
  leadingEdge: CalendarTradeSlice;
  trailingEdge: CalendarTradeSlice;
}

export interface CalendarFinancials {
  /** Displayed-month days only; this is the map used by the month grid. */
  days: ReadonlyMap<string, DayAggregate>;
  totals: MonthTotals;
  weeks: WeekSummary[];
  /** False for a failed read or unsafe/mixed-currency primary aggregation. */
  monthAvailable: boolean;
  /** One completeness flag per visible grid row. */
  weekAvailability: boolean[];
  monthAggregationFailed: boolean;
  weekAggregationFailed: boolean;
}

/**
 * Builds the two deliberately separate financial views of a Calendar month.
 *
 * Month figures and grid cells consume only the protected primary month slice. Edge
 * slices are admitted only to weekly summaries. If an edge read is incomplete, the row
 * that needs it is marked unavailable even though its partial arithmetic is still present
 * internally; callers must use weekAvailability before displaying it. A currency or safe
 * integer failure fails closed as well.
 */
export function buildCalendarFinancials(
  month: MonthKey,
  slices: CalendarTradeSlices,
): CalendarFinancials {
  const grid = monthGrid(month);
  const bounds = monthBounds(month);
  const emptyDays = aggregateDays([]);

  let days: ReadonlyMap<string, DayAggregate> = emptyDays;
  let totals = monthTotals(month, emptyDays);
  let monthAvailable = slices.month.status === "complete";
  let monthAggregationFailed = false;

  if (slices.month.status === "complete") {
    try {
      days = aggregateDays(slices.month.trades,{groups:slices.month.groups,groupReadUnavailable:slices.month.groupReadUnavailable});
      totals = monthTotals(month, days);
    } catch {
      monthAvailable = false;
      monthAggregationFailed = true;
      days = emptyDays;
      totals = monthTotals(month, emptyDays);
    }
  }

  let weeks = grid.map(emptyWeekSummary);
  const needsLeadingEdge = grid.map((row) =>
    bounds ? row.some((cell) => cell.tradingDay < bounds.from) : false,
  );
  const needsTrailingEdge = grid.map((row) =>
    bounds ? row.some((cell) => cell.tradingDay > bounds.to) : false,
  );
  const weekAvailability = grid.map((_row, index) => {
    if (!monthAvailable || !bounds) return false;
    return (
      (!needsLeadingEdge[index] || slices.leadingEdge.status === "complete") &&
      (!needsTrailingEdge[index] || slices.trailingEdge.status === "complete")
    );
  });
  let weekAggregationFailed = false;

  if (monthAvailable && slices.month.status === "complete") {
    const weeklyDays = new Map(days);
    const mergeEdge = (
      slice: CalendarTradeSlice,
      neededByRow: readonly boolean[],
    ): void => {
      if (slice.status !== "complete") return;
      try {
        for (const [tradingDay, day] of aggregateDays(slice.trades,{groups:slice.groups,groupReadUnavailable:slice.groupReadUnavailable})) {
          weeklyDays.set(tradingDay, day);
        }
      } catch {
        weekAggregationFailed = true;
        neededByRow.forEach((needed, index) => {
          if (needed) weekAvailability[index] = false;
        });
      }
    };

    mergeEdge(slices.leadingEdge, needsLeadingEdge);
    mergeEdge(slices.trailingEdge, needsTrailingEdge);

    weeks = grid.map((row, index) => {
      try {
        return summarizeWeek(row, index, weeklyDays);
      } catch {
        /* A mixed-currency or unsafe row is unavailable; unrelated rows stay valid. */
        weekAggregationFailed = true;
        weekAvailability[index] = false;
        return emptyWeekSummary(row, index);
      }
    });
  }

  return {
    days,
    totals,
    weeks,
    monthAvailable,
    weekAvailability,
    monthAggregationFailed,
    weekAggregationFailed,
  };
}

/* ────────────────────────────────────────────────────────── days without trades ───── */

/**
 * The stretch of calendar an account was actually trading across.
 *
 * Its own first and last trading day, inclusive. Null when the account has never traded,
 * which is different from an empty span: there is no stretch at all, so no day inside it.
 */
export interface TradedSpan {
  first: string;
  last: string;
}

/**
 * Whether a day is one this account traded through and did not trade.
 *
 * ─── Why the span, and not "every past weekday" ────────────────────────────────────
 *
 * Because Vertsai holds no market calendar. Given only the trades, the product cannot
 * tell a genuinely flat session from a public holiday, an early close, or a market this
 * account does not follow — so "every past weekday with no trades" would assert a fact
 * about the market that nothing here knows.
 *
 * What the trades *do* establish is when this account was in play: between its own first
 * and last trade it was demonstrably trading, so a day inside that stretch with nothing
 * on it is a day this trader had the opportunity and did not take it. Before the first
 * trade and after the last, the account simply was not running, and an empty day says
 * nothing about behaviour. That is the honest line, and it is drawn from data the product
 * actually has.
 *
 * ─── And why Saturday and Sunday are excluded ─────────────────────────────────────
 *
 * A weekend with nothing on it is not a day a trader passed up; for almost every market
 * it is a day there was nothing to pass up. Marking it would put eight or nine grey
 * labels on every month that say nothing about behaviour, and drown the handful that do.
 * The weekday test is a property of the date itself, so it needs no market calendar and
 * no external service — unlike a public holiday, which genuinely cannot be known here and
 * is therefore still counted. That remains the honest limit of this rule.
 *
 * Excluding a weekend from *this classification* hides nothing: a weekend that really
 * holds a trade, an event or a note still renders all three, because each is drawn from
 * its own record rather than from this function. What a quiet weekend loses is only the
 * "no trades" label it had no business carrying.
 *
 * A future date can never qualify either, because no trade can be later than the last one.
 */
export function isNoTradeDay(
  tradingDay: string,
  days: ReadonlyMap<string, DayAggregate>,
  span: TradedSpan | null,
): boolean {
  if (span === null) return false;
  if (!isTradingDay(tradingDay)) return false;
  if (days.has(tradingDay)) return false;
  if (isWeekend(tradingDay)) return false;

  /* ISO dates compare lexicographically, which for this shape is chronological. */
  return tradingDay >= span.first && tradingDay <= span.last;
}

/**
 * Whether a civil date is a Saturday or a Sunday.
 *
 * Read through Date.UTC as pure civil arithmetic, the same way the grid is built: the
 * string names a square on a calendar, never an instant, so no zone is involved and no
 * daylight-saving boundary can move it.
 */
export function isWeekend(tradingDay: string): boolean {
  if (!isTradingDay(tradingDay)) return false;
  const weekday = new Date(`${tradingDay}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}
