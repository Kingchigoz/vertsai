import { cn } from "@/lib/cn";
import { formatPnl, money } from "@/lib/trading/money";
import {
  dayOutcome,
  isNoTradeDay,
  type CalendarCell,
  type DayAggregate,
  type TradedSpan,
} from "@/lib/trading/calendar";
import type { CalendarEvent, CalendarNote } from "@/lib/trading/calendar-entries";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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
 * a quiet day still says "No trades", and events and notes still show their own dots.
 *
 * ─── What a cell shows, and what it refuses to show ────────────────────────────────
 *
 * A day with trades shows its net P&L and its trade count, both taken from the canonical
 * trade records. A day with none shows its number and nothing else — no zero, no dash, no
 * placeholder. An empty day is the most common day in any month and dressing it up as a
 * result would be a lie told thirty times a screen.
 *
 * ─── Why each week is its own element ──────────────────────────────────────────────
 *
 * So that a week is a thing the page can lay out. The card is a subgrid of the Calendar's
 * own grid from xl up, which is what lets each week here share a row track with its summary
 * in the rail — the two columns line up because they sit on the same tracks, not because
 * anyone matched their heights. That needs one box per week; a single seven-column grid of
 * N×7 cells has rows you can see but cannot address.
 *
 * The two wrappers below go to `display: contents` at the same breakpoint, because subgrid
 * needs an unbroken chain of grid parents. They are a horizontal scroller for narrow
 * screens, and at xl the column is always wider than the grid's minimum, so there is
 * nothing to scroll and nothing lost by removing their boxes.
 *
 * ─── Why a marker is a dot and a word ──────────────────────────────────────────────
 *
 * Six or seven of these can land in one cell, and each one wrapped in its own filled pill
 * turned the month into a field of chips competing with the figures that matter. A dot
 * carries the colour and the text carries the meaning, stacked directly under the day's
 * result rather than pinned to the floor of the cell — a marker belongs to the day, and a
 * gap between it and the figures it sits with reads as a different thing entirely.
 */
export function CalendarMonthGrid({
  weeks,
  days,
  events,
  notes,
  today,
  tradedSpan,
  currency,
}: {
  weeks: CalendarCell[][];
  days: ReadonlyMap<string, DayAggregate>;
  events: ReadonlyMap<string, CalendarEvent[]>;
  notes: ReadonlyMap<string, CalendarNote[]>;
  today: string;
  /** The account's own first and last traded day, or null if it has never traded. */
  tradedSpan: TradedSpan | null;
  currency: string;
}) {
  return (
    <div
      className={cn(
        "border-line bg-surface/40 overflow-hidden rounded-2xl border",
        "xl:grid xl:grid-rows-subgrid xl:[grid-row:3/-1]",
      )}
    >
      <div className="overflow-x-auto xl:contents">
        <div className="min-w-[42rem] xl:contents">
          <div className="border-line text-muted grid grid-cols-7 border-b">
            {WEEKDAYS.map((weekday) => (
              <div key={weekday} className="px-3 py-2 text-center text-[0.8125rem] font-medium">
                {weekday}
              </div>
            ))}
          </div>

          {weeks.map((week) => (
            <div key={week[0].tradingDay} className="grid grid-cols-7">
              {week.map((cell) => {
              /*
               * Only this month's protected day map reaches the grid. Neighboring edge
               * trades are kept separate for the cross-month weekly summaries, so borrowed
               * cells never receive or display another month's financial aggregate.
               */
              const totals = cell.inMonth ? days.get(cell.tradingDay) : undefined;
              const dayEvents = events.get(cell.tradingDay) ?? [];
              const dayNotes = notes.get(cell.tradingDay) ?? [];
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
                    "border-line relative flex min-h-[6.5rem] flex-col gap-1 border-r border-b p-2 last:border-r-0",
                    cell.inMonth ? "" : "opacity-45",
                  )}
                  /*
                   * A day that made or lost money says so with its ground as well as its
                   * figure. Purely a reading of the P&L already computed above — no state,
                   * nothing clickable, and a day that netted nothing keeps the plain cell.
                   */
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
                        ? "text-accent font-semibold"
                        : cell.inMonth
                          ? "text-text"
                          : "text-faint",
                    )}
                  >
                    {cell.day}
                  </span>

                  {noTrades ? (
                    <span className="text-muted flex items-center gap-1.5 text-[0.75rem] leading-tight">
                      <Dot color="var(--calendar-flat)" />
                      No trades
                    </span>
                  ) : null}

                  {totals ? (
                    <span className="flex flex-col gap-0.5">
                      <span
                        className={cn(
                          "text-[0.9375rem] leading-none font-semibold",
                          outcome === "profit" && "text-accent",
                          outcome === "loss" && "text-error",
                          outcome === "scratch" && "text-muted",
                        )}
                      >
                        {formatPnl(money(totals.netPnlMinor, currency))}
                      </span>
                      <span className="text-muted text-[0.75rem] leading-tight">
                        {totals.trades} {totals.trades === 1 ? "trade" : "trades"}
                      </span>
                    </span>
                  ) : null}

                  {dayEvents.length > 0 || dayNotes.length > 0 ? (
                    <span className="flex flex-col gap-0.5 pt-0.5">
                      {dayEvents.slice(0, 2).map((event) => (
                        <span
                          key={event.id}
                          title={event.title}
                          className="text-muted flex items-center gap-1.5 text-[0.6875rem] leading-tight"
                        >
                          <Dot
                            color={
                              event.category === "earnings"
                                ? "var(--calendar-earnings)"
                                : "var(--calendar-flat)"
                            }
                          />
                          <span className="truncate">{event.title}</span>
                        </span>
                      ))}
                      {dayEvents.length > 2 ? (
                        <span className="text-faint pl-3 text-[0.6875rem] leading-tight">
                          +{dayEvents.length - 2} more
                        </span>
                      ) : null}
                      {dayNotes.length > 0 ? (
                        <span
                          title={`${dayNotes.length} ${dayNotes.length === 1 ? "note" : "notes"}`}
                          className="flex items-center gap-1.5 text-[0.6875rem] leading-tight"
                          style={{ color: "var(--calendar-note)" }}
                        >
                          <Dot color="var(--calendar-note)" />
                          {dayNotes.length > 1 ? `${dayNotes.length} Notes` : "Note"}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <Legend />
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

/**
 * What the marks on the month mean — a footer of the calendar, not a caption beneath it.
 *
 * ─── Why impact is not in here ─────────────────────────────────────────────────────
 *
 * Importance is no longer part of the Event UI. The grid classifies a marker by what the
 * event *is* instead, and the only kind that earns its own colour here is an earnings date;
 * every other event keeps the neutral marker.
 *
 * ─── Why this lists four marks and the grid draws six ──────────────────────────────
 *
 * "No trades" and the plain marker every non-earnings event carries are both still drawn
 * above — isNoTradeDay still classifies a quiet day inside the account's trading span, and
 * an economic or personal event still gets its dot. They are simply not explained here:
 * the legend names the marks a trader has to be told the meaning of, and a grey day with
 * "No trades" written in it, or an event showing its own title, says what it is already.
 */
function Legend() {
  const items = [
    { label: "Profitable day", color: "var(--color-accent)" },
    { label: "Losing day", color: "var(--color-error)" },
    { label: "Earnings event", color: "var(--calendar-earnings)" },
    { label: "Note", color: "var(--calendar-note)" },
  ];

  return (
    /*
     * Spread across the footer rather than bunched at its left: equal columns, so the four
     * marks divide the calendar's own width and the row reads as a key to the month above
     * it. Two columns on a narrow screen, where four would squeeze the labels — the count
     * changes, the spacing never becomes a measurement.
     */
    <ul className="border-line text-muted grid grid-cols-2 gap-x-4 gap-y-1.5 border-t px-4 py-2.5 text-[0.75rem] sm:grid-cols-4">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <Dot color={item.color} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
