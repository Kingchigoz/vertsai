import { redirect } from "next/navigation";
import { CalendarRange } from "lucide-react";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { readAccountTradedSpan, readMonthTrades } from "@/lib/firestore/calendar-month";
import { resolveTradeReferences } from "@/lib/firestore/trades";
import { listEvents, listNotes } from "@/lib/firestore/calendar";
import { computeTradingDay, isTradingDay } from "@/lib/trading/trading-day";
import {
  aggregateDays,
  isMonthKey,
  monthBounds,
  monthGrid,
  monthOf,
  monthTotals,
  shiftMonth,
} from "@/lib/trading/calendar";
import { byDate, compareEvents } from "@/lib/trading/calendar-entries";
import { EmptyState } from "@/components/ui/EmptyState";
import { ButtonLink } from "@/components/ui/Button";
import { CalendarMonthGrid } from "@/components/app/CalendarMonthGrid";
import { CalendarDayPanel, CalendarMonthSummary } from "@/components/app/CalendarDayPanel";
import { CalendarChrome } from "@/components/app/CalendarChrome";
import { CalendarEventsTab } from "@/components/app/CalendarEventsTab";
import { CalendarNotesTab } from "@/components/app/CalendarNotesTab";

export const metadata = { title: "Calendar" };

const TABS = ["calendar", "events", "notes"] as const;
type Tab = (typeof TABS)[number];

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * Calendar: the trader's own history, arranged by date.
 *
 * ─── One account at a time, and why ────────────────────────────────────────────────
 *
 * Every figure on this page is money, and money.ts is explicit that the product never
 * adds two currencies: addMoney refuses a mismatch outright. A calendar showing "all
 * accounts" would therefore either have to pick a currency and be wrong, or convert at a
 * rate Vertsai does not hold. So the calendar is scoped to one real account, chosen by
 * the trader, and its currency is that account's own.
 *
 * That scope is the whole page, not just its money. Trades, P&L, events, notes and the
 * trades a note may link to all belong to the selected account, and switching account
 * switches all of them together. An event or note written before this rule has no account
 * and is not shown here at all — it would otherwise have to be attributed to an account
 * nobody chose for it.
 *
 * ─── Which day a trade lands on ────────────────────────────────────────────────────
 *
 * The trade's own `tradingDay`, computed once at write time from the account's IANA
 * timezone and day boundary. Never the UTC date of `closedAt`, never the server's local
 * date, and never recomputed here — a trade that shows on Monday in Trades shows on
 * Monday here because both read the same stored string. "Today" is likewise computed in
 * the selected account's zone, so the highlighted cell is the trader's today rather than
 * the machine's.
 *
 * ─── Where the month's numbers come from ───────────────────────────────────────────
 *
 * From the trades themselves, over the month's inclusive trading-day range, summing the
 * canonical `netPnlMinor`. There is a materialised per-day rollup in account-days, and it
 * is the right source for long spans — but it is keyed by a `dayRollupGeneration` that is
 * null until a rebuild has run, and it carries totals without the winner/loser split this
 * page shows. So the calendar reads the records themselves and cannot disagree with
 * Trades — through the paged reader, never the capped one, because a month that happened
 * to hold more trades than a cap would otherwise go quietly wrong rather than loudly.
 */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fcalendar");

  const params = await searchParams;
  const accounts = await listAccounts(user.uid);

  const tab: Tab = (TABS as readonly string[]).includes(one(params.tab))
    ? (one(params.tab) as Tab)
    : "calendar";

  if (accounts.length === 0) {
    return (
      <div className="mx-auto max-w-2xl py-16">
        <EmptyState
          icon={CalendarRange}
          label="Calendar"
          title="Add an account to start your calendar"
          description="The calendar arranges your trades, events and notes by date. It needs an account first, because a trading day — and the currency its results are counted in — is defined by the account it belongs to."
          action={
            <ButtonLink href="/app/accounts/new" variant="primary">
              Add an account
            </ButtonLink>
          }
        />
      </div>
    );
  }

  /* An account id from the URL is honoured only if this trader actually owns it. */
  const requested = one(params.account);
  const account = accounts.find((candidate) => candidate.id === requested) ?? accounts[0];

  const today = computeTradingDay(new Date(), account.timezone, account.dayBoundaryMinutes);

  const month = isMonthKey(one(params.month)) ? one(params.month) : (monthOf(today) as string);
  const bounds = monthBounds(month);
  if (!bounds) redirect("/app/calendar");

  const requestedDay = one(params.day);
  const selected =
    isTradingDay(requestedDay) && monthOf(requestedDay) === month
      ? requestedDay
      : monthOf(today) === month
        ? today
        : bounds.from;

  /*
   * Calendar View needs all three month sources, and every one of them is asked for this
   * account: the selected account is the whole context of this page, not merely a filter on
   * its trades. Events and Notes are therefore queried by [accountId, date] rather than by
   * date alone, so another account's records are never read, let alone rendered. Every read
   * remains rooted at this uid and bounded by the month.
   *
   * Notes also reads this account's bounded month Trades, because those are the choices in
   * its link picker — and being account-scoped is what keeps that picker from offering a
   * trade the note would not be allowed to link to.
   */
  const [monthTrades, eventPage, notePage, tradedSpanRead] = await Promise.all([
    tab !== "events"
      ? readMonthTrades(user.uid, account.id, bounds.from, bounds.to)
      : Promise.resolve({ status: "complete" as const, trades: [] }),
    tab !== "notes"
      ? listEvents(user.uid, account.id, bounds.from, bounds.to)
      : Promise.resolve({ entries: [], truncated: false }),
    tab !== "events"
      ? listNotes(user.uid, account.id, bounds.from, bounds.to)
      : Promise.resolve({ entries: [], truncated: false }),
    /*
     * The account's own trading life, two index probes. Needed to tell an empty day the
     * trader traded through from one before they started or after they stopped. Only the
     * month grid classifies days, so only that tab pays for it.
     */
    tab === "calendar"
      ? readAccountTradedSpan(user.uid, account.id)
      : Promise.resolve({ status: "complete" as const, span: null }),
  ]);

  const monthTradeRecords = monthTrades.status === "complete" ? monthTrades.trades : [];
  let tradeDataAvailable = monthTrades.status === "complete";
  const tradedSpanAvailable = tradedSpanRead.status === "complete";
  const tradedSpan = tradedSpanAvailable ? tradedSpanRead.span : null;
  let days = aggregateDays([]);
  let totals = monthTotals(month, days);
  if (tradeDataAvailable) {
    try {
      days = aggregateDays(monthTradeRecords);
      totals = monthTotals(month, days);
    } catch (error) {
      /* Currency mismatch or unsafe minor-unit accumulation: never show partial money. */
      console.error(
        `[calendar] month aggregation unavailable: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
      tradeDataAvailable = false;
      days = aggregateDays([]);
      totals = monthTotals(month, days);
    }
  }
  const events = eventPage.entries;
  const notes = notePage.entries;
  /*
   * What a note may be linked to: the month's own trades, as the picker needs them and
   * nothing more. This is display data — the server proves ownership again before any id
   * reaches storage, so this list is a convenience, never the authority.
   */
  const linkableTrades = monthTradeRecords.map((trade) => ({
    id: trade.id,
    tradingDay: trade.tradingDay,
    symbol: trade.symbol,
    accountId: trade.accountId,
  }));
  const linkableIds = new Set(linkableTrades.map((trade) => trade.id));
  const linkedIdsOutsideMonth = [
    ...new Set(notes.flatMap((note) => note.tradeIds).filter((id) => !linkableIds.has(id))),
  ];
  const resolvedLinkedTrades =
    tab === "notes" && linkedIdsOutsideMonth.length > 0
      ? (await resolveTradeReferences(user.uid, linkedIdsOutsideMonth, account.id)).map((trade) => ({
          id: trade.id,
          tradingDay: trade.tradingDay,
          symbol: trade.symbol,
          accountId: trade.accountId,
        }))
      : [];

  const eventsByDate = byDate([...events].sort(compareEvents));
  const notesByDate = byDate(notes);

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${bounds.from}T00:00:00Z`));

  const dayLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${selected}T00:00:00Z`));

  /*
   * The month-picker's own state is a year in the URL. Keeping it there rather than in a
   * client component means the panel survives the navigations it makes — stepping a year
   * reloads the page with the panel still open on that year — and the whole control works
   * with JavaScript disabled, like the rest of this page's navigation.
   */
  const picker = isMonthKey(`${one(params.picker)}-01`) ? one(params.picker) : "";

  const shortDayLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${selected}T00:00:00Z`));

  /*
   * The neighbouring days, as civil arithmetic through Date.UTC — never by adding hours,
   * which is wrong on the two nights a year a day is not 24 hours long. Null at the edges
   * of the month: this panel belongs to the month on screen, and stepping past it is what
   * the month arrows are for.
   */
  const step = (days: number): string | null => {
    const at = new Date(`${selected}T00:00:00Z`);
    at.setUTCDate(at.getUTCDate() + days);
    const next = at.toISOString().slice(0, 10);
    return monthOf(next) === month ? next : null;
  };

  const previousDay = step(-1);
  const nextDay = step(1);

  const href = (
    next: Partial<{ tab: string; month: string; day: string; account: string; picker: string }>,
  ) => {
    const query = new URLSearchParams();
    const merged = { tab, month, day: selected, account: account.id, picker: "", ...next };
    if (merged.tab !== "calendar") query.set("tab", merged.tab);
    if (merged.account) query.set("account", merged.account);
    if (merged.month) query.set("month", merged.month);
    if (merged.day) query.set("day", merged.day);
    if (merged.picker) query.set("picker", merged.picker);
    const search = query.toString();
    return search ? `/app/calendar?${search}` : "/app/calendar";
  };

  return (
    <div className="flex flex-col gap-5 py-6">
      <CalendarChrome
        tab={tab}
        accounts={accounts}
        account={account}
        monthLabel={monthLabel}
        month={month}
        pickerYear={picker}
        href={href}
        todayHref={href({ month: monthOf(today) as string, day: today })}
        previousHref={href({ month: shiftMonth(month, -1), day: "" })}
        nextHref={href({ month: shiftMonth(month, 1), day: "" })}
      />

      {!tradeDataAvailable || !tradedSpanAvailable || eventPage.truncated || notePage.truncated ? (
        <div
          role="status"
          className="border-caution/40 bg-caution/8 text-muted rounded-xl border px-4 py-3 text-[0.8125rem]"
        >
          {!tradeDataAvailable ? (
            <span className="block">
              Trade totals are unavailable because this month could not be read completely.
              Partial financial results are hidden.
            </span>
          ) : null}
          {!tradedSpanAvailable ? (
            <span className="block">
              No-trade markers are temporarily unavailable. Trades, P&amp;L, events and
              notes are still shown from their authoritative records.
            </span>
          ) : null}
          {eventPage.truncated || notePage.truncated ? (
            <span className="block">
              This month has more saved calendar entries than this view can show. Visible
              entries are incomplete.
            </span>
          ) : null}
        </div>
      ) : null}

      {tab === "calendar" ? (
        /*
         * The calendar is the page; the day rail is the margin note beside it. The ratio is
         * fixed rather than fractional so the rail stays the width of the figures it holds
         * while the month takes every pixel the viewport can spare.
         */
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0">
            <CalendarMonthGrid
              weeks={monthGrid(month)}
              days={days}
              events={eventsByDate}
              notes={notesByDate}
              selected={selected}
              today={today}
              tradedSpan={tradeDataAvailable && tradedSpanAvailable ? tradedSpan : null}
              currency={account.currency}
              hrefFor={(day) => href({ month: monthOf(day) ?? month, day })}
            />
          </div>

          <div className="flex flex-col gap-4">
            {tradeDataAvailable && days.size === 0 ? (
              <CalendarMonthSummary
                monthLabel={monthLabel}
                month={totals}
                currency={account.currency}
                hasAnyTrades={false}
              />
            ) : null}

            <CalendarDayPanel
              label={dayLabel}
              shortLabel={shortDayLabel}
              monthLabel={monthLabel}
              totals={days.get(selected)}
              month={totals}
              events={eventsByDate.get(selected) ?? []}
              notes={notesByDate.get(selected) ?? []}
              currency={account.currency}
              accountName={account.name}
              tradeDataAvailable={tradeDataAvailable}
              links={{
                previousDay: previousDay ? href({ day: previousDay }) : null,
                nextDay: nextDay ? href({ day: nextDay }) : null,
                /*
                 * A real destination today: this account's trades on this trading day, in
                 * the Trades screen that already knows how to show them. When the Day view
                 * exists this is the one line that changes.
                 */
                dayDetails: `/app/trades?account=${encodeURIComponent(account.id)}&from=${selected}&to=${selected}`,
                allNotes: href({ tab: "notes" }),
              }}
            />
          </div>
        </div>
      ) : null}

      {tab === "events" ? (
        <CalendarEventsTab
          events={[...events].sort(compareEvents)}
          accountId={account.id}
          defaultDate={selected}
        />
      ) : null}

      {tab === "notes" ? (
        <CalendarNotesTab
          notes={notes}
          accountId={account.id}
          trades={linkableTrades}
          resolvedTrades={[...linkableTrades, ...resolvedLinkedTrades]}
          defaultDate={selected}
        />
      ) : null}
    </div>
  );
}
