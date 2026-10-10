import { cn } from "@/lib/cn";
import { formatPnl, money } from "@/lib/trading/money";
import {
  dayOutcome,
  isNoTradeDay,
  type CalendarCell,
  type DayAggregate,
  type TradedSpan,
  type WeekSummary,
} from "@/lib/trading/calendar";

import { CalendarWeekSummary } from "./CalendarMonthStats";

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/**
 * The month, as the calendar a trader recognises.
 *
 * ─── Why a cell is not a control ───────────────────────────────────────────────────
 *
 * A day used to be a link that selected it, back when a panel beside the grid described
 * the selected day. That panel is now the month's own figures, so selecting a day changed
 * nothing on screen — and a cell that highlights itself, takes focus and offers a pointer
 * while doing nothing teaches a trader that this product's controls are decorative. So the
 * cell is a plain block until there is something for clicking a day to do.
 *
 * What stays is the marking that reports real state: today is still lettered in the accent,
 * and a quiet day still says "No trades". Events and notes are no longer part of Calendar,
 * so a cell carries only the day's trading result.
 *
 * ─── What a cell shows, and what it refuses to show ────────────────────────────────
 *
 * A day with trades shows its net P&L and its trade count, both taken from the canonical
 * trade records. A day with none shows its number and nothing else — no zero, no dash, no
 * placeholder. An empty day is the most common day in any month and dressing it up as a
 * result would be a lie told thirty times a screen.
 *
 * ─── Each week carries its own result ──────────────────────────────────────────────
 *
 * A week is one row element, and its result is the last thing in it (CalendarWeekSummary):
 * the eighth column from xl up, and below xl a band spanning the row directly beneath its
 * seven days. Either way it is part of that week's row, inside the same calendar, so week
 * three's result cannot sit anywhere but beside or beneath week three.
 *
 * ─── Seven columns at every width ──────────────────────────────────────────────────
 *
 * The month is never scrolled sideways. A day's figure is sized to its own cell (container
 * units), so a large amount shrinks to fit rather than being clipped or rounded. On a phone a
 * cell is too narrow for any amount to fit whole, so it keeps its date and its profit or loss
 * ground, the figure stays in the text for screen readers, and the exact result for the week
 * is in the band directly under the row.
 */
/* Seven day columns; from xl an eighth, narrower, for the week's result. */
export const ROW = "grid grid-cols-7 xl:grid-cols-[repeat(7,minmax(0,1fr))_minmax(8.5rem,0.8fr)]";

/** The calendar card, its weekday row and one day's cell: shared with the loading skeleton so the two cannot drift. */
export const GRID_CARD = "border-line bg-surface/40 overflow-hidden rounded-2xl border [&>:last-child>*]:border-b-0";
export const WEEKDAY_ROW = "border-line text-muted border-b";
export const WEEKDAY_CELL = "px-1 py-2 text-center text-[0.8125rem] font-medium sm:px-3";
export const WEEK_HEADING = "border-line-strong hidden border-l px-2.5 py-2 text-[0.8125rem] font-medium xl:block";
export const DAY_CELL = cn(
  "border-line @container relative flex min-w-0 flex-col gap-1 p-1.5 sm:p-2 xl:border-b",
  /* Below xl a week's band is the foot of its own days: no rule between them, the rule after the band. */
  "min-h-[3.25rem] sm:min-h-[calc(6.5rem+var(--calendar-wide,0px)*0.085)]",
);

export function CalendarMonthGrid({
  weeks,
  days,
  today,
  tradedSpan,
  currency,
  weekSummaries,
  weekAvailability,
  focusDays = [],
}: {
  weeks: CalendarCell[][];
  days: ReadonlyMap<string, DayAggregate>;
  today: string;
  /** The account's own first and last traded day, or null if it has never traded. */
  tradedSpan: TradedSpan | null;
  currency: string;
  /** Each grid row's result, matched to its row by the row's first day. */
  weekSummaries: readonly WeekSummary[];
  /** False only for rows whose month or required neighbouring edge is incomplete; same order as weekSummaries. */
  weekAvailability: readonly boolean[];
  /** Days another surface asked to point out (lib/calendar-focus): outlined, and named for screen readers. */
  focusDays?: readonly string[];
}) {
  const focused = new Set(focusDays);
  const summaryOf = new Map(weekSummaries.map((week, index) => [week.from, { week, available: weekAvailability[index] === true }]));

  return (
    /* The last week's rules would double the card's own edge, so its bottom rules are dropped: the border is the bottom. */
    <div className={GRID_CARD}>
          <div className={cn(ROW, WEEKDAY_ROW)}>
            {WEEKDAYS.map((weekday) => (
              <div key={weekday} className={WEEKDAY_CELL}>
                {weekday}
              </div>
            ))}
            <div className={WEEK_HEADING}>Week</div>
          </div>

          {weeks.map((week) => {
            const summary = summaryOf.get(week[0].tradingDay);
            return (
            <div key={week[0].tradingDay} className={ROW}>
              {week.map((cell, column) => {
              /*
               * Only this month's protected day map reaches the grid. Neighboring edge
               * trades are kept separate for the cross-month weekly summaries, so borrowed
               * cells never receive or display another month's financial aggregate.
               */
              const totals = cell.inMonth ? days.get(cell.tradingDay) : undefined;
              const outcome = totals ? dayOutcome(totals.netPnlMinor) : null;
              /*
               * Only a day inside this month, inside the account's trading life, with
               * nothing on it. A filler day borrowed from a neighbouring month is never
               * marked — it is shown for context, and this month's classification is not a
               * claim about it.
               */
              const noTrades = cell.inMonth && isNoTradeDay(cell.tradingDay, days, tradedSpan);

              return (
                <div
                  key={cell.tradingDay}
                  className={cn(
                    DAY_CELL,
                    /* Saturday's right edge is the card's own below xl, and the week's divider from xl. */
                    column < 6 && "border-r",
                    cell.inMonth ? "" : "opacity-45",
                    focused.has(cell.tradingDay) && cell.inMonth && "ring-accent/70 relative ring-2 ring-inset",
                  )}
                  /*
                   * A day that made or lost money says so with its ground as well as its
                   * figure. Purely a reading of the P&L already computed above — no state,
                   * nothing clickable, and a day that netted nothing keeps the plain cell.
                   */
                  /* 6.5rem through 1920 (3.25rem on a phone); taller on a large screen, so a wide day is not letterboxed. */
                  style={
                    outcome === "profit"
                      ? { background: "var(--calendar-profit-wash)" }
                      : outcome === "loss"
                        ? { background: "var(--calendar-loss-wash)" }
                        : undefined
                  }
                >
                  <span
                    className={cn(
                      "text-[0.8125rem] leading-none",
                      cell.tradingDay === today
                        ? "font-semibold text-(--calendar-emerald)"
                        : cell.inMonth
                          ? "text-text"
                          : "text-faint",
                    )}
                  >
                    {cell.day}
                    {focused.has(cell.tradingDay) && cell.inMonth ? <span className="sr-only">, from your Insight</span> : null}
                  </span>

                  {noTrades ? (
                    /* On a phone a dot means "traded" (below), so the quiet day keeps its words for screen readers only. */
                    <span className="text-muted flex items-center gap-1.5 text-[0.75rem] leading-tight max-sm:sr-only">
                      <Dot color="var(--calendar-flat)" />
                      No trades
                    </span>
                  ) : null}

                  {totals ? (
                    /* On a phone the figure cannot fit whole, so a traded day is marked by its outcome; a netted-out day has no ground to say so. */
                    <span aria-hidden="true" className="flex sm:hidden">
                      <Dot color={outcome === "profit" ? "var(--color-accent)" : outcome === "loss" ? "var(--color-error)" : "var(--calendar-flat)"} />
                    </span>
                  ) : null}

                  {totals ? (
                    <span className="flex min-w-0 flex-col gap-0.5 max-sm:sr-only">
                      <span
                        className={cn(
                          "text-[clamp(0.6875rem,15cqi,0.9375rem)] leading-none font-semibold whitespace-nowrap tabular-nums",
                          outcome === "profit" && "text-(--calendar-emerald)",
                          outcome === "loss" && "text-(--calendar-loss)",
                          outcome === "scratch" && "text-muted",
                        )}
                      >
                        {totals.netPnlMinor===null?<span aria-label="Financial result unavailable">—</span>:formatPnl(money(totals.netPnlMinor, currency))}
                      </span>
                      <span className="text-muted text-[clamp(0.6875rem,13cqi,0.75rem)] leading-tight whitespace-nowrap">
                        {totals.trades} {totals.trades === 1 ? "trade" : "trades"}
                      </span>
                    </span>
                  ) : null}

                </div>
                );
              })}
              {summary ? <CalendarWeekSummary week={summary.week} currency={currency} available={summary.available} /> : null}
            </div>
            );
          })}
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="size-1.5 shrink-0 rounded-full"
      style={{ background: color }}
    />
  );
}
