import Link from "next/link";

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
const DAY_LABEL = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * The month, as the calendar a trader recognises.
 *
 * ─── Every cell is a link ──────────────────────────────────────────────────────────
 *
 * Selecting a day is a navigation, not a client state: the selected day lives in the URL,
 * so the day panel beside this grid is rendered on the server from the same read as the
 * grid. That costs a round trip and buys three things — a selected day survives a reload,
 * it can be linked to, and there is no second copy of "what day is chosen" that can drift
 * from the first.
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
  selected,
  today,
  tradedSpan,
  currency,
  hrefFor,
}: {
  weeks: CalendarCell[][];
  days: ReadonlyMap<string, DayAggregate>;
  events: ReadonlyMap<string, CalendarEvent[]>;
  notes: ReadonlyMap<string, CalendarNote[]>;
  selected: string;
  today: string;
  /** The account's own first and last traded day, or null if it has never traded. */
  tradedSpan: TradedSpan | null;
  currency: string;
  hrefFor: (tradingDay: string) => string;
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
               * Only this month's own days carry figures. The read spans the whole grid so
               * the weekly breakdown can sum entire rows, which means a neighbouring
               * month's cell now *has* an aggregate — and showing it here would put
               * August's money in September's calendar.
               */
              const totals = cell.inMonth ? days.get(cell.tradingDay) : undefined;
              const dayEvents = events.get(cell.tradingDay) ?? [];
              const dayNotes = notes.get(cell.tradingDay) ?? [];
              const outcome = totals ? dayOutcome(totals.netPnlMinor) : null;
              const isSelected = cell.tradingDay === selected;
              /*
               * Only a day inside this month, inside the account's trading life, with
               * nothing on it. A filler day borrowed from a neighbouring month is never
               * marked — it is shown for context, and this month's classification is not a
               * claim about it.
               */
              const noTrades = cell.inMonth && isNoTradeDay(cell.tradingDay, days, tradedSpan);

              return (
                <Link
                  key={cell.tradingDay}
                  href={hrefFor(cell.tradingDay)}
                  scroll={false}
                  aria-label={`${DAY_LABEL.format(new Date(`${cell.tradingDay}T00:00:00Z`))}${cell.tradingDay === today ? ", today" : ""}`}
                  aria-current={isSelected ? "date" : undefined}
                  className={cn(
                    "border-line ease-out-soft relative flex min-h-[6.5rem] flex-col gap-1 border-r border-b p-2 transition-colors duration-150 last:border-r-0",
                    "focus-visible:outline-accent focus-visible:z-10 focus-visible:outline-2",
                    cell.inMonth ? "hover:bg-surface" : "opacity-45",
                    isSelected && "ring-accent bg-surface z-10 ring-2 ring-inset",
                  )}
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
                </Link>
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
 * An event's importance is still recorded and still shown in the Events tab, where a
 * trader is reading events as events. On the month grid it was doing a different job —
 * colouring every marker by a scale most markers do not need — so the grid classifies by
 * what an event *is* instead, and the only kind that earns its own colour here is an
 * earnings date. Nothing was removed from the model to achieve that.
 *
 * "No trades" means a day inside this account's own first-to-last trading span that has
 * nothing on it — see isNoTradeDay. It is not "every empty weekday", because without a
 * market calendar the product cannot tell a flat session from a holiday.
 */
function Legend() {
  const items = [
    { label: "Profitable day", color: "var(--color-accent)" },
    { label: "Losing day", color: "var(--color-error)" },
    { label: "No trades", color: "var(--calendar-flat)" },
    { label: "Earnings event", color: "var(--calendar-earnings)" },
    { label: "Other event", color: "var(--calendar-flat)" },
    { label: "Note", color: "var(--calendar-note)" },
  ];

  return (
    <ul className="border-line text-muted flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t px-3 py-2.5 text-[0.75rem]">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <Dot color={item.color} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
