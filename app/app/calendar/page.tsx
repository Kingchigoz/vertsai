import Link from "next/link";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { listAccountDays } from "@/lib/firestore/account-days";
import {
  readAccountTradedSpan,
  readCalendarTrades,
  readMonthTrades,
} from "@/lib/firestore/calendar-month";
import { listSetups } from "@/lib/firestore/setups";
import { computeTradingDay } from "@/lib/trading/trading-day";
import {
  buildCalendarFinancials,
  calendarTradeRanges,
  isMonthKey,
  monthBounds,
  monthGrid,
  monthOf,
  shiftMonth,
} from "@/lib/trading/calendar";
import { compareMonths, monthStats } from "@/lib/trading/calendar-stats";
import { readEquityHistory } from "@/app/app/accounts/[accountId]/equity-history";
import { CalendarMonthGrid } from "@/components/app/CalendarMonthGrid";
import { CalendarMonthResult } from "@/components/app/CalendarMonthStats";
import { CalendarHeader, CalendarNoAccount } from "@/components/app/CalendarChrome";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { presenceTag } from "@/lib/presence-server";
import { requestedCalendarAccount } from "@/lib/calendar-account";
import { CalendarLayout } from "@/components/app/CalendarLayout";
import { CalendarToolbar } from "@/components/app/CalendarToolbar";
import { CalendarStats } from "@/components/app/CalendarStats";
import { readCalendarFocus } from "@/lib/calendar-focus";
import { AppPage } from "@/components/layout/AppPage";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";

export const metadata = { title: "Calendar" };

const TABS = ["calendar", "stats"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS = [
  { id: "calendar", label: "Calendar" },
  { id: "stats", label: "Stats" },
] as const;

const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function labelOf(from: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${from}T00:00:00Z`),
  );
}

/**
 * Calendar: the trader's own history, arranged by date, and what the month came to.
 *
 * ─── One account at a time, and why ────────────────────────────────────────────────
 *
 * Every figure on this page is money, and money.ts is explicit that the product never
 * adds two currencies: addMoney refuses a mismatch outright. A calendar showing "all
 * accounts" would therefore either have to pick a currency and be wrong, or convert at a
 * rate Vertsai does not hold. So the calendar is scoped to one real account, chosen by
 * the trader, and its currency is that account's own. Switching account switches both
 * tabs together.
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
 * canonical `netPnlMinor`, through the paged reader rather than a capped one: a month that
 * cannot be read completely is reported as such, and its figures are withheld rather than
 * shown partial. Stats reads the selected and previous months that way, and the six-month
 * view from the account's day rollups — one query, not six months of trades.
 *
 * ─── Events and Notes ──────────────────────────────────────────────────────────────
 *
 * No longer part of the Calendar. Their stored records, repository and actions are left
 * exactly as they are; this page simply no longer reads or shows them. An old ?tab=events
 * or ?tab=notes link lands on the Calendar.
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
      <>
        {/* What the next loading screen may assume (lib/presence): no account. */}
        <PresenceStamp tag={presenceTag(user.uid)} accounts={false} />
        <CalendarNoAccount />
      </>
    );
  }

  /* An account id from the URL is honoured only if this trader actually owns it. */
  const requested = requestedCalendarAccount(params.account) ?? "";
  const account = accounts.find((candidate) => candidate.id === requested) ?? accounts[0];

  const theme = await workspaceTheme(user.uid);

  const today = computeTradingDay(new Date(), account.timezone, account.dayBoundaryMinutes);

  const month = isMonthKey(one(params.month)) ? one(params.month) : (monthOf(today) as string);
  const bounds = monthBounds(month);
  if (!bounds) redirect("/app/calendar");

  const monthLabel = labelOf(bounds.from);
  const previousMonth = shiftMonth(month, -1);
  const previousBounds = monthBounds(previousMonth);
  if (!previousBounds) redirect("/app/calendar");

  /*
   * The month-picker's own state is a year in the URL. Keeping it there rather than in a
   * client component means the panel survives the navigations it makes — stepping a year
   * reloads the page with the panel still open on that year — and the whole control works
   * with JavaScript disabled, like the rest of this page's navigation.
   */
  const picker = isMonthKey(`${one(params.picker)}-01`) ? one(params.picker) : "";

  const href = (next: Partial<{ tab: string; month: string; account: string; picker: string }>) => {
    const query = new URLSearchParams();
    const merged = { tab, month, account: account.id, picker: "", ...next };
    if (merged.tab !== "calendar") query.set("tab", merged.tab);
    if (merged.account) query.set("account", merged.account);
    if (merged.month) query.set("month", merged.month);
    if (merged.picker) query.set("picker", merged.picker);
    const search = query.toString();
    return search ? `/app/calendar?${search}` : "/app/calendar";
  };

  const tabs = TAB_LABELS.map((item) => ({ id: item.id, label: item.label, href: href({ tab: item.id }) }));
  const pickerYearShown = picker === "" ? Number(month.slice(0, 4)) : Number(picker);

  const toolbarLinks = {
    previousHref: href({ month: previousMonth }),
    nextHref: href({ month: shiftMonth(month, 1) }),
    picker: {
      month,
      monthLabel,
      openYear: picker === "" ? null : pickerYearShown,
      previousYearHref: href({ picker: String(pickerYearShown - 1) }),
      nextYearHref: href({ picker: String(pickerYearShown + 1) }),
      months: MONTH_LABELS.map((label, index) => {
        const key = `${pickerYearShown}-${String(index + 1).padStart(2, "0")}`;
        return { key, label, href: href({ month: key, picker: "" }) };
      }),
    },
  };

  const header = <CalendarHeader accounts={accounts} account={account} href={href} />;
  const toolbar = <CalendarToolbar links={toolbarLinks} />;

  /* ── Stats ───────────────────────────────────────────────────────────────────── */

  if (tab === "stats") {
    /*
     * Four bounded reads, in parallel, and nothing else: the selected month's Trades, the
     * previous month's for the comparisons, the account's day rollups for the six-month view,
     * and the setups' names. Every panel derives from these; none reads for itself.
     */
    const [monthRead, previousRead, history, setups] = await Promise.all([
      readMonthTrades(user.uid, account.id, bounds.from, bounds.to),
      readMonthTrades(user.uid, account.id, previousBounds.from, previousBounds.to),
      readEquityHistory(account.dayRollupGeneration, (generation) =>
        listAccountDays(user.uid, account.id, generation),
      ),
      listSetups(user.uid).catch((error: unknown) => {
        console.error("[calendar] setup names unavailable", error);
        return null;
      }),
    ]);

    const current = monthRead.status === "complete" && (monthRead.groups?.size || monthRead.groupReadUnavailable)
      ? monthStats(month, monthRead.trades, { groups: monthRead.groups, groupReadUnavailable: monthRead.groupReadUnavailable })
      : monthRead.status === "complete" ? monthStats(month, monthRead.trades) : null;
    const previous = previousRead.status === "complete" && (previousRead.groups?.size || previousRead.groupReadUnavailable)
      ? monthStats(previousMonth, previousRead.trades, { groups: previousRead.groups, groupReadUnavailable: previousRead.groupReadUnavailable })
      : previousRead.status === "complete" ? monthStats(previousMonth, previousRead.trades) : null;

    return (
      <WorkspaceBackdrop theme={theme}>
        <PresenceStamp tag={presenceTag(user.uid)} accounts />
        <AppPage className="flex flex-col gap-5 py-6">
          {header}
          <CalendarLayout tabs={tabs} activeTab="stats" toolbar={toolbar} toolbarInline>
            <CalendarStats
              month={month}
              monthLabel={monthLabel}
              previousMonthLabel={labelOf(previousBounds.from)}
              currency={account.currency}
              trades={monthRead.status === "complete" ? monthRead.trades : null}
              stats={current}
              comparison={current ? compareMonths(current, previous) : null}
              history={history}
              setupNames={setups ? new Map(setups.map((setup) => [setup.id, setup.name])) : null}
            />
          </CalendarLayout>
        </AppPage>
      </WorkspaceBackdrop>
    );
  }

  /* ── Calendar ────────────────────────────────────────────────────────────────── */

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

  const [tradeReads, tradedSpanRead] = await Promise.all([
    readCalendarTrades(user.uid, account.id, tradeRanges),
    /*
     * The account's own trading life, two index probes. Needed to tell an empty day the
     * trader traded through from one before they started or after they stopped.
     */
    readAccountTradedSpan(user.uid, account.id),
  ]);

  /* Days another surface (Insights) asked to point out in this month, if any: outlined, nothing more. */
  const focus = readCalendarFocus(params, month);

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

  return (
    <WorkspaceBackdrop theme={theme}>
      <PresenceStamp tag={presenceTag(user.uid)} accounts />
      <AppPage className="flex flex-col gap-5 py-6">
        {header}

        {!tradeDataAvailable || (tradeDataAvailable && !weeklyDataAvailable) || !tradedSpanAvailable ? (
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
            {tradeDataAvailable && !weeklyDataAvailable ? (
              <span className="block">
                One or more cross-month weekly totals could not be read completely. Affected
                weekly figures are withheld; the month&apos;s P&amp;L remains complete.
              </span>
            ) : null}
            {!tradedSpanAvailable ? (
              <span className="block">
                No-trade markers are temporarily unavailable. Trades and P&amp;L are still shown
                from their authoritative records.
              </span>
            ) : null}
          </div>
        ) : null}

        {focus.days.length ? (
          <p role="status" className="text-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.8125rem]">
            <span aria-hidden="true" className="ring-accent/70 size-3 rounded-[3px] ring-2 ring-inset" />
            {focus.days.length === 1 ? "The day from your Insight is outlined." : `${focus.days.length} days from your Insight are outlined.`}
            {focus.back ? (
              <Link href={focus.back} className="text-accent hover:text-accent-light font-medium underline-offset-4 hover:underline">
                Back to the Insight
              </Link>
            ) : null}
          </p>
        ) : null}

        <CalendarLayout
          tabs={tabs}
          activeTab="calendar"
          /* The month's result is read beside the month it belongs to; the trade counts and ratios live in Stats. */
          toolbar={
            <CalendarToolbar links={toolbarLinks}>
              <CalendarMonthResult totals={totals} currency={account.currency} monthAvailable={tradeDataAvailable} />
            </CalendarToolbar>
          }
        >
          {/* Each week's result is part of its own row (CalendarMonthGrid), never a separate list. */}
          <CalendarMonthGrid
            weeks={grid}
            days={days}
            today={today}
            tradedSpan={tradeDataAvailable && tradedSpanAvailable ? tradedSpan : null}
            currency={account.currency}
            weekSummaries={financials.weeks}
            weekAvailability={financials.weekAvailability}
            focusDays={focus.days}
          />
        </CalendarLayout>
      </AppPage>
    </WorkspaceBackdrop>
  );
}
