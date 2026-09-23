import { redirect } from "next/navigation";
import { CalendarRange } from "lucide-react";

import { cn } from "@/lib/cn";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import {
  readAccountTradedSpan,
  readCalendarTrades,
  readMonthTrades,
} from "@/lib/firestore/calendar-month";
import { resolveTradeReferences } from "@/lib/firestore/trades";
import { listEvents, listNotes } from "@/lib/firestore/calendar";
import { computeTradingDay, isTradingDay } from "@/lib/trading/trading-day";
import {
  buildCalendarFinancials,
  calendarTradeRanges,
  isMonthKey,
  monthBounds,
  monthGrid,
  monthOf,
  shiftMonth,
} from "@/lib/trading/calendar";
import { byDate, compareEvents } from "@/lib/trading/calendar-entries";
import { EmptyState } from "@/components/ui/EmptyState";
import { ButtonLink } from "@/components/ui/Button";
import { CalendarMonthGrid } from "@/components/app/CalendarMonthGrid";
import { CalendarMonthStats } from "@/components/app/CalendarMonthStats";
import { CalendarHeader } from "@/components/app/CalendarChrome";
import { CalendarLayout } from "@/components/app/CalendarLayout";
import { CalendarToolbar } from "@/components/app/CalendarToolbar";
import { CalendarEventsTab } from "@/components/app/CalendarEventsTab";
import { CalendarNotesTab } from "@/components/app/CalendarNotesTab";

export const metadata = { title: "Calendar" };

const TABS = ["calendar", "events", "notes"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS = [
  { id: "calendar", label: "Calendar View" },
  { id: "events", label: "Events" },
  { id: "notes", label: "Notes" },
] as const;

const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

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

  /*
   * The grid and its three disjoint financial ranges.
   *
   * The displayed month keeps the 40×200 protection to itself. Only the borrowed cells
   * before and after it are separate reads, used by the two cross-month weekly rows and by
   * nothing else. A busy neighboring date therefore cannot consume the month's allowance.
   */
  const grid = monthGrid(month);
  const tradeRanges = calendarTradeRanges(month);
  if (!tradeRanges) redirect("/app/calendar");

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
  const emptyTradeRead = { status: "complete" as const, trades: [] };
  const tradeReadsPromise =
    tab === "calendar"
      ? readCalendarTrades(user.uid, account.id, tradeRanges)
      : tab === "notes"
        ? readMonthTrades(user.uid, account.id, bounds.from, bounds.to).then((monthRead) => ({
            month: monthRead,
            leadingEdge: emptyTradeRead,
            trailingEdge: emptyTradeRead,
          }))
        : Promise.resolve({
            month: emptyTradeRead,
            leadingEdge: emptyTradeRead,
            trailingEdge: emptyTradeRead,
          });

  const [tradeReads, eventPage, notePage, tradedSpanRead] = await Promise.all([
    tradeReadsPromise,
    tab !== "notes"
      ? listEvents(user.uid, account.id, bounds.from, bounds.to)
      : Promise.resolve({ entries: [], truncated: false }),
    /* All three tabs need notes now: Events reads the ones written against an event. */
    listNotes(user.uid, account.id, bounds.from, bounds.to),
    /*
     * The account's own trading life, two index probes. Needed to tell an empty day the
     * trader traded through from one before they started or after they stopped. Only the
     * month grid classifies days, so only that tab pays for it.
     */
    tab === "calendar"
      ? readAccountTradedSpan(user.uid, account.id)
      : Promise.resolve({ status: "complete" as const, span: null }),
  ]);

  const monthTradeRecords =
    tradeReads.month.status === "complete" ? tradeReads.month.trades : [];
  const financials = buildCalendarFinancials(month, tradeReads);
  const tradeDataAvailable = financials.monthAvailable;
  const weeklyDataAvailable = financials.weekAvailability.every(Boolean);
  const tradedSpanAvailable = tradedSpanRead.status === "complete";
  const tradedSpan = tradedSpanAvailable ? tradedSpanRead.span : null;
  const { days, totals } = financials;
  if (financials.monthAggregationFailed) {
    console.error("[calendar] month aggregation unavailable: unsafe or mixed-currency data");
  }
  if (financials.weekAggregationFailed) {
    console.error("[calendar] weekly aggregation unavailable: unsafe or mixed-currency data");
  }
  const events = eventPage.entries;
  const notes = notePage.entries;
  /*
   * What a note may be linked to: the month's own trades, as the picker needs them and
   * nothing more. This is display data — the server proves ownership again before any id
   * reaches storage, so this list is a convenience, never the authority.
   */
  const linkableTrades = monthTradeRecords
    /* Defensive even though the primary read is already bounded to this month. */
    .filter((trade) => monthOf(trade.tradingDay) === month)
    .map((trade) => ({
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

  /*
   * Which event the inspector is open on, if any.
   *
   * In the URL like every other piece of this page's state, which buys three things: the
   * panel survives a reload and can be linked to, the page itself knows it is open and can
   * give it room, and — the part that matters most — the id is resolved against the
   * account-scoped list rather than fetched on its own. An id belonging to another account
   * simply does not resolve here, so there is no route through this panel to another
   * account's event, and nothing to weaken by getting a lookup wrong.
   */
  const selectedEvent =
    tab === "events"
      ? (events.find((entry) => entry.id === one(params.event)) ?? null)
      : null;

  /*
   * What the inspector shows about the selected event, both sides of it resolved here.
   *
   * ─── The month is the boundary, and that is the product rule ─────────────────────
   *
   * The notes are filtered out of this account's own displayed month rather than fetched
   * by event id. That is deliberate, not a shortcut: the Calendar's window is a month, and
   * the panel is a view onto the month being read — selected account, displayed month,
   * selected event. Viewing September shows September's notes about this event and no
   * others, which is why a note written from this panel takes the event's own date.
   *
   * So this must not become a [accountId, eventId] query. Doing so would pull every month
   * into a panel the trader opened from one, and would add a composite index to carry data
   * nobody asked to see. If that ever changes it is a product decision, not a refactor.
   *
   * The trades are resolved by id through the Trades repository, which reads them under
   * this uid and enforces the account itself; ids that no longer resolve simply do not come
   * back, and the panel reports the shortfall rather than showing a remembered ghost.
   */
  const selectedEventNotes = selectedEvent
    ? notes.filter((note) => note.eventId === selectedEvent.id)
    : [];

  const selectedEventTrades =
    selectedEvent && selectedEvent.tradeIds.length > 0
      ? (
          await resolveTradeReferences(user.uid, selectedEvent.tradeIds, account.id)
        ).map((trade) => ({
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

  /*
   * The month-picker's own state is a year in the URL. Keeping it there rather than in a
   * client component means the panel survives the navigations it makes — stepping a year
   * reloads the page with the panel still open on that year — and the whole control works
   * with JavaScript disabled, like the rest of this page's navigation.
   */
  const picker = isMonthKey(`${one(params.picker)}-01`) ? one(params.picker) : "";

  const href = (
    next: Partial<{
      tab: string;
      month: string;
      day: string;
      account: string;
      picker: string;
      event: string;
    }>,
  ) => {
    const query = new URLSearchParams();
    const merged = {
      tab,
      month,
      day: selected,
      account: account.id,
      picker: "",
      event: selectedEvent?.id ?? "",
      ...next,
    };
    if (merged.tab !== "calendar") query.set("tab", merged.tab);
    if (merged.account) query.set("account", merged.account);
    if (merged.month) query.set("month", merged.month);
    if (merged.day) query.set("day", merged.day);
    if (merged.picker) query.set("picker", merged.picker);
    if (merged.event) query.set("event", merged.event);
    const search = query.toString();
    return search ? `/app/calendar?${search}` : "/app/calendar";
  };

  /*
   * Every URL this page emits, built here and handed down as data.
   *
   * The Events and Notes tabs are client components — they hold filter and edit state — so
   * the chrome they render cannot be given an href() function to call. The page owns the
   * query-string shape either way; this just hands over the finished links instead of the
   * means to build them.
   */
  const tabs = TAB_LABELS.map((item) => ({
    id: item.id,
    label: item.label,
    href: href({ tab: item.id }),
  }));

  const pickerYearShown = picker === "" ? Number(month.slice(0, 4)) : Number(picker);

  const toolbarLinks = {
    todayHref: href({ month: monthOf(today) as string, day: today }),
    previousHref: href({ month: shiftMonth(month, -1), day: "" }),
    nextHref: href({ month: shiftMonth(month, 1), day: "" }),
    picker: {
      month,
      monthLabel,
      openYear: picker === "" ? null : pickerYearShown,
      previousYearHref: href({ picker: String(pickerYearShown - 1) }),
      nextYearHref: href({ picker: String(pickerYearShown + 1) }),
      months: MONTH_LABELS.map((label, index) => {
        const key = `${pickerYearShown}-${String(index + 1).padStart(2, "0")}`;
        /* Choosing a month clears the day, so the new month picks its own. */
        return { key, label, href: href({ month: key, day: "", picker: "" }) };
      }),
    },
  };

  return (
    /*
     * The inspector is a full-height panel fixed to the right of the viewport, so the page
     * reserves the width rather than the panel overlapping it. Reserving it here, above the
     * header, is what keeps the account selector and the tabs clear of it — the whole
     * content area narrows, exactly as the approved design shows.
     */
    <div className={cn("flex flex-col gap-5 py-6", selectedEvent && "xl:pr-[27rem]")}>
      <CalendarHeader tab={tab} accounts={accounts} account={account} href={href} />

      {!tradeDataAvailable ||
      (tab === "calendar" && tradeDataAvailable && !weeklyDataAvailable) ||
      !tradedSpanAvailable ||
      eventPage.truncated ||
      notePage.truncated ? (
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
          {tab === "calendar" && tradeDataAvailable && !weeklyDataAvailable ? (
            <span className="block">
              One or more cross-month weekly totals could not be read completely. Affected
              weekly figures are withheld; Month stats remain complete.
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
        <CalendarLayout
          tabs={tabs}
          activeTab="calendar"
          /* One shared row per week, so the rail's summaries line up with the grid. */
          weekRows={grid.length}
          toolbar={<CalendarToolbar links={toolbarLinks} />}
          rail={
            <CalendarMonthStats
              monthLabel={monthLabel}
              totals={totals}
              weeks={financials.weeks}
              currency={account.currency}
              monthAvailable={tradeDataAvailable}
              weekAvailability={financials.weekAvailability}
            />
          }
        >
          <CalendarMonthGrid
            weeks={monthGrid(month)}
            days={days}
            events={eventsByDate}
            notes={notesByDate}
            today={today}
            tradedSpan={tradeDataAvailable && tradedSpanAvailable ? tradedSpan : null}
            currency={account.currency}
          />
        </CalendarLayout>
      ) : null}

      {tab === "events" ? (
        <CalendarEventsTab
          events={[...events].sort(compareEvents)}
          accountId={account.id}
          defaultDate={selected}
          monthLabel={monthLabel}
          tabs={tabs}
          toolbarLinks={toolbarLinks}
          selectedEvent={selectedEvent}
          selectedEventNotes={selectedEventNotes}
          selectedEventTrades={selectedEventTrades}
          linkableTrades={linkableTrades}
          detailsHrefs={Object.fromEntries(
            events.map((entry) => [entry.id, href({ event: entry.id })]),
          )}
          closeDetailsHref={href({ event: "" })}
        />
      ) : null}

      {tab === "notes" ? (
        <CalendarNotesTab
          notes={notes}
          accountId={account.id}
          trades={linkableTrades}
          resolvedTrades={[...linkableTrades, ...resolvedLinkedTrades]}
          defaultDate={selected}
          tabs={tabs}
          toolbarLinks={toolbarLinks}
        />
      ) : null}
    </div>
  );
}
