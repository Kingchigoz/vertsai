import { cn } from "@/lib/cn";
import { formatMoney, formatPnl, money } from "@/lib/trading/money";
import { dayOutcome, type MonthTotals, type WeekSummary } from "@/lib/trading/calendar";

/**
 * The month's result and each week's, as Calendar reads them.
 *
 * ─── Where every figure comes from ─────────────────────────────────────────────────
 *
 * The month figure uses the same displayed-month day aggregates as the grid, grouped from
 * each trade's canonical `netPnlMinor` by its stored `tradingDay`. The first and last weekly
 * rows additionally use only the neighbouring dates borrowed by those grid rows; those edge
 * trades never enter the month figure or any displayed-month cell. So a week that borrows a
 * neighbour's day can carry money no cell in its row shows, and the weeks do not add up to
 * the month. Both are true, and neither is smoothed over here.
 *
 * Trade counts, win rate and profit factor belong to Stats; Calendar shows the result only.
 *
 * ─── And when the month could not be read ──────────────────────────────────────────
 *
 * The figure is withheld as a dash. A month that hit the paging ceiling is not a flat month,
 * and printing a total from a partial read is the one failure this feature is built to
 * avoid. An incomplete edge read withholds only the cross-month week that needs it.
 */

function tone(netPnlMinor: number): string {
  const outcome = dayOutcome(netPnlMinor);
  return outcome === "profit" ? "text-(--calendar-emerald)" : outcome === "loss" ? "text-(--calendar-loss)" : "text-muted";
}

/** The month's P&L, as a reading beside the month control. Text, not a card. */
export function CalendarMonthResult({
  totals,
  currency,
  monthAvailable,
}: {
  totals: MonthTotals;
  currency: string;
  /** False when this month's trades could not be read completely. */
  monthAvailable: boolean;
}) {
  return (
    <p className="flex items-baseline gap-2.5">
      <span className="text-muted text-[0.8125rem]">Month P&amp;L</span>
      {monthAvailable&&totals.netPnlMinor!==null ? (
        <span className={cn("text-[1.125rem] leading-none font-semibold tracking-[-0.01em] tabular-nums", tone(totals.netPnlMinor))}>
          {totals.trades === 0 ? formatMoney(money(0, currency)) : formatPnl(money(totals.netPnlMinor, currency))}
        </span>
      ) : (
        <span className="text-muted text-[1.125rem] leading-none font-semibold">
          —<span className="sr-only"> unavailable</span>
        </span>
      )}
    </p>
  );
}

/**
 * One week's result, as the last cell of that week's own row.
 *
 * ─── One element, two placements ───────────────────────────────────────────────────
 *
 * From xl up it is the row's eighth column: the week's total, read where a ledger keeps its
 * row totals. Narrower, seven day columns are all a row can hold, so the same element spans
 * them as a band directly beneath its week, still inside the calendar and still part of that
 * row. It is never a separate list of weeks and it never repeats the dates the row already
 * shows.
 *
 * ─── Why it is not a control ───────────────────────────────────────────────────────
 *
 * It is a reading of its row and nothing more: no link, no chevron, no hover, and nothing
 * the keyboard stops on. A row total that looked pressable and did nothing would be worse
 * than one that plainly does not.
 */
/** A week's band (a column from xl): shared with the loading skeleton so the two cannot drift. */
export const WEEK_BAND = cn(
  "border-line-strong bg-surface-raised/45 col-span-7 flex items-baseline gap-x-3 border-b px-3 py-2",
  "xl:col-span-1 xl:flex-col xl:items-start xl:gap-1 xl:border-l xl:border-b-line xl:p-2.5",
);

export function CalendarWeekSummary({
  week,
  currency,
  available,
}: {
  week: WeekSummary;
  currency: string;
  available: boolean;
}) {
  /* A week with nothing in it says so in the day cells' own words, rather than "0 trades · 0 days". */
  const facts = !available
    ? "Unavailable"
    : week.trades === 0
      ? "No trades"
      : `${week.trades} ${week.trades === 1 ? "trade" : "trades"} · ${week.tradedDays} ${week.tradedDays === 1 ? "day" : "days"}`;

  return (
    <div className={WEEK_BAND}>
      {/* Read in this order as a band (week, facts, result at the right); the column restacks it as week, result, facts. */}
      <span className="text-muted text-[0.8125rem] leading-none">Week {week.index}</span>
      <span className="text-faint text-[0.75rem] leading-none whitespace-nowrap xl:order-3 xl:text-muted">{facts}</span>
      <span
        className={cn(
          "ml-auto text-[0.9375rem] leading-none font-semibold tabular-nums xl:order-2 xl:ml-0 xl:mt-1 xl:text-[1rem]",
          available&&week.netPnlMinor!==null ? tone(week.netPnlMinor) : "text-muted",
        )}
      >
        {!available||week.netPnlMinor===null ? "—" : week.trades === 0 ? formatMoney(money(0, currency)) : formatPnl(money(week.netPnlMinor, currency))}
      </span>
    </div>
  );
}
