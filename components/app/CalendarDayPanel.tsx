import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Wallet,
} from "lucide-react";

import { cn } from "@/lib/cn";
import { formatPnl, money } from "@/lib/trading/money";
import { EmptyState } from "@/components/ui/EmptyState";
import { dayOutcome, type DayAggregate, type MonthTotals } from "@/lib/trading/calendar";
import {
  EVENT_CATEGORY_LABELS,
  type CalendarEvent,
  type CalendarNote,
} from "@/lib/trading/calendar-entries";

/**
 * The selected day, in three cards: what happened, how it broke down, what was written.
 *
 * ─── Why the shape changes with the day rather than filling in blanks ──────────────
 *
 * A day with no trades has no P&L, no win count and no loss count — not zero of them,
 * none. Rendering "0 trades · $0.00 · 0 winners" would be three numbers that look like
 * measurements and are not. So a day without trading shows what it does have — its
 * events, its notes, the month around it — and simply omits the rest.
 *
 * ─── And why an unavailable month is not an empty one ──────────────────────────────
 *
 * When the month's trades could not be read completely, every day's totals are absent —
 * but that means "not known", not "nothing happened". Zeroes there would invent a flat
 * day out of a failed read, so both cards say so instead. This distinction is the reason
 * `tradeDataAvailable` is separate from `totals` being undefined.
 */

/**
 * Where this panel's links go.
 *
 * Kept as data rather than built here so the page owns every URL it emits, and so
 * `dayDetails` can be repointed at the Day view in one place when that exists. Today it
 * goes to the trades this day actually holds, which is a real destination rather than a
 * button that waits for a feature.
 */
export interface DayLinks {
  previousDay: string | null;
  nextDay: string | null;
  dayDetails: string;
  allNotes: string;
}

export function CalendarDayPanel({
  label,
  shortLabel,
  monthLabel,
  totals,
  month,
  events,
  notes,
  currency,
  accountName,
  tradeDataAvailable = true,
  links,
}: {
  label: string;
  /** "May 15" — the notes card is titled by the day, as the reference titles it. */
  shortLabel: string;
  monthLabel: string;
  totals: DayAggregate | undefined;
  month: MonthTotals;
  events: readonly CalendarEvent[];
  notes: readonly CalendarNote[];
  currency: string;
  accountName: string;
  tradeDataAvailable?: boolean;
  links: DayLinks;
}) {
  const outcome = totals ? dayOutcome(totals.netPnlMinor) : null;

  return (
    /*
     * A rail beside the calendar on a wide screen, and two rows beneath it on a narrow one.
     * Stacked full-width these three cards became strips of air with a number at each end,
     * so below the rail breakpoint they pair up and the notes card runs the full width —
     * the same information, reflowed deliberately rather than stretched.
     */
    <div className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-1">
      {/* ── The day itself ─────────────────────────────────────────────────────── */}
      <section className="bg-surface border-line rounded-2xl border p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-text flex min-w-0 items-center gap-2 text-[0.875rem] font-medium">
            <CalendarDays className="text-muted size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </p>

          <div className="flex items-center gap-0.5">
            <DayStep href={links.previousDay} label="Previous day" direction="previous" />
            <DayStep href={links.nextDay} label="Next day" direction="next" />
          </div>
        </div>

        {!tradeDataAvailable ? (
          <div className="mt-3">
            <p className="text-text text-[0.875rem]">Trade totals unavailable</p>
            <p className="text-muted mt-1 text-[0.8125rem]">
              This month could not be read completely, so Vertsai is not showing partial P&amp;L
              or trade counts as though they were final.
            </p>
          </div>
        ) : totals ? (
          <div className="mt-3 grid grid-cols-[1.4fr_1fr] items-end gap-3">
            <div className="min-w-0">
              <p
                className={cn(
                  "truncate text-[1.75rem] leading-none font-semibold tracking-[-0.02em]",
                  outcome === "profit" && "text-accent",
                  outcome === "loss" && "text-error",
                  outcome === "scratch" && "text-muted",
                )}
              >
                {formatPnl(money(totals.netPnlMinor, currency))}
              </p>
              <p className="text-muted mt-1 text-[0.75rem]">Day P&amp;L</p>
            </div>

            <div>
              <p className="text-text text-[1.75rem] leading-none font-semibold tabular-nums">
                {totals.trades}
              </p>
              <p className="text-muted mt-1 text-[0.75rem]">
                {totals.trades === 1 ? "Trade" : "Trades"}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-muted mt-2.5 text-[0.8125rem]">No trades on this day.</p>
        )}

        {/* What is pinned to this date. Every row is a record the trader created. */}
        {events.length > 0 || notes.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1.5">
            {events.map((event) => (
              <li
                key={event.id}
                className="bg-surface-raised flex items-start gap-2.5 rounded-xl px-3 py-2.5"
              >
                <Dot
                  color={
                    event.category === "earnings"
                      ? "var(--calendar-earnings)"
                      : "var(--calendar-flat)"
                  }
                  className="mt-1.5"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-text truncate text-[0.875rem] leading-tight">{event.title}</p>
                  <p className="text-muted mt-1 text-[0.75rem] leading-tight">
                    {event.time ?? "All day"} · {EVENT_CATEGORY_LABELS[event.category]}
                    {event.markets ? ` · ${event.markets}` : ""}
                  </p>
                  {event.notes ? (
                    <p className="text-muted mt-1 text-[0.75rem] break-words whitespace-pre-line">
                      {event.notes}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}

            {notes.map((note) => (
              <li
                key={note.id}
                className="bg-surface-raised flex items-start gap-2.5 rounded-xl px-3 py-2.5"
              >
                <Dot color="var(--calendar-note)" className="mt-1" />
                <div className="min-w-0 flex-1">
                  <p className="text-muted text-[0.75rem] leading-tight">Note</p>
                  <p className="text-text mt-1 text-[0.875rem] leading-tight break-words">
                    {note.body}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        <Link
          href={links.dayDetails}
          className="bg-accent text-on-accent ease-out-soft mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl text-[0.875rem] font-semibold transition-colors duration-150 hover:opacity-90"
        >
          View day details
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </section>

      {/* ── Day breakdown ──────────────────────────────────────────────────────── */}
      <section className="bg-surface border-line rounded-2xl border p-4">
        <h2 className="text-text text-[0.875rem] font-semibold">Day breakdown</h2>

        {!tradeDataAvailable ? (
          <p className="text-muted mt-2.5 text-[0.8125rem]">
            Unavailable — this month could not be read completely. These figures are withheld
            rather than shown as zero.
          </p>
        ) : totals ? (
          /* Separated rather than spaced: the reference reads as a table, and hairlines
             hold the label/value pairing at a density gaps alone cannot. */
          <dl className="divide-line/70 mt-2 divide-y text-[0.8125rem]">
            <BreakdownRow
              icon={<BarChart3 className="text-muted size-4" aria-hidden="true" />}
              label="Trades"
              value={String(totals.trades)}
            />
            <BreakdownRow
              icon={<Dot color="var(--color-accent)" />}
              label="Winning trades"
              value={String(totals.winning)}
            />
            <BreakdownRow
              icon={<Dot color="var(--color-error)" />}
              label="Losing trades"
              value={String(totals.losing)}
            />
            {totals.open > 0 ? (
              <BreakdownRow
                icon={<Dot color="var(--calendar-flat)" />}
                label="Still open"
                value={String(totals.open)}
                hint="Realised results to date included"
              />
            ) : null}
            <BreakdownRow
              icon={<Wallet className="text-muted size-4" aria-hidden="true" />}
              label="Account"
              value={accountName}
            />
            <BreakdownRow
              icon={<CircleDollarSign className="text-muted size-4" aria-hidden="true" />}
              label="Net P&L"
              value={formatPnl(money(totals.netPnlMinor, currency))}
              tone={outcome}
            />
          </dl>
        ) : (
          <p className="text-muted mt-2.5 text-[0.8125rem]">
            {month.tradedDays > 0
              ? `Nothing traded on this day. ${monthLabel}: ${formatPnl(money(month.netPnlMinor, currency))} across ${month.tradedDays} ${month.tradedDays === 1 ? "day" : "days"} traded.`
              : `No trading activity in ${monthLabel} yet.`}
          </p>
        )}
      </section>

      {/* ── Notes for the selected date ────────────────────────────────────────── */}
      <section className="bg-surface border-line rounded-2xl border p-4 sm:col-span-2 xl:col-span-1">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-text text-[0.875rem] font-semibold">Notes for {shortLabel}</h2>
          <Link
            href={links.allNotes}
            className="text-muted hover:text-text ease-out-soft inline-flex shrink-0 items-center gap-1 text-[0.8125rem] transition-colors duration-150"
          >
            View all
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>

        {notes.length > 0 ? (
          <ul className="mt-2.5 flex flex-col gap-2">
            {notes.map((note) => (
              <li key={note.id} className="flex items-start gap-2.5">
                <Dot color="var(--calendar-note)" className="mt-1" />
                <p className="text-text text-[0.875rem] leading-snug break-words whitespace-pre-line">
                  {note.body}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-faint mt-2 text-[0.8125rem]">Nothing written for this day yet.</p>
        )}
      </section>
    </div>
  );
}

function Dot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-2.5 shrink-0 rounded-full", className)}
      style={{ background: color }}
    />
  );
}

/**
 * One step to the neighbouring day.
 *
 * Absent rather than disabled at the edges of the month: this panel belongs to the month
 * on screen, and a control that looks pressable but refuses is worse than one that is
 * simply not offered. Stepping past the month is what the month arrows are for.
 */
function DayStep({
  href,
  label,
  direction,
}: {
  href: string | null;
  label: string;
  direction: "previous" | "next";
}) {
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;

  if (!href) {
    return (
      <span
        aria-hidden="true"
        className="text-faint/40 inline-flex size-7 items-center justify-center"
      >
        <Icon className="size-4" />
      </span>
    );
  }

  return (
    <Link
      href={href}
      aria-label={label}
      scroll={false}
      className="text-muted hover:text-text hover:bg-surface-raised ease-out-soft inline-flex size-7 items-center justify-center rounded-lg transition-colors duration-150"
    >
      <Icon className="size-4" aria-hidden="true" />
    </Link>
  );
}

function BreakdownRow({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: "profit" | "loss" | "scratch" | null;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
      <dt className="text-muted flex items-baseline gap-2.5">
        <span className="inline-flex w-4 shrink-0 justify-center self-center">{icon}</span>
        <span>
          {label}
          {hint ? (
            <span className="text-faint block text-[0.6875rem] leading-tight">{hint}</span>
          ) : null}
        </span>
      </dt>
      <dd
        className={cn(
          "text-text shrink-0 tabular-nums",
          tone === "profit" && "text-accent",
          tone === "loss" && "text-error",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** The month's own standing, shown when the month holds no trades at all. */
export function CalendarMonthSummary({
  monthLabel,
  month,
  currency,
  hasAnyTrades,
}: {
  monthLabel: string;
  month: MonthTotals;
  currency: string;
  hasAnyTrades: boolean;
}) {
  if (!hasAnyTrades) {
    return (
      <section className="bg-surface border-line rounded-2xl border p-4">
        <EmptyState
          icon={CalendarDays}
          title="No trading activity yet"
          description={`Your daily summary for ${monthLabel} will appear here once trades land on these dates.`}
        />
      </section>
    );
  }

  return (
    <section className="bg-surface border-line rounded-2xl border p-4">
      <p className="text-muted text-[0.8125rem]">{monthLabel}</p>
      <p
        className={cn(
          "mt-2.5 text-[1.75rem] leading-none font-semibold tracking-[-0.02em]",
          month.netPnlMinor > 0 && "text-accent",
          month.netPnlMinor < 0 && "text-error",
          month.netPnlMinor === 0 && "text-muted",
        )}
      >
        {formatPnl(money(month.netPnlMinor, currency))}
      </p>
      <dl className="divide-line/70 border-line mt-3 divide-y border-t pt-1 text-[0.8125rem]">
        <BreakdownRow
          icon={<BarChart3 className="text-muted size-4" aria-hidden="true" />}
          label="Days traded"
          value={String(month.tradedDays)}
        />
        <BreakdownRow
          icon={<BarChart3 className="text-muted size-4" aria-hidden="true" />}
          label="Trades"
          value={String(month.trades)}
        />
        <BreakdownRow
          icon={<Dot color="var(--color-accent)" />}
          label="Winning trades"
          value={String(month.winning)}
        />
        <BreakdownRow
          icon={<Dot color="var(--color-error)" />}
          label="Losing trades"
          value={String(month.losing)}
        />
      </dl>
    </section>
  );
}
