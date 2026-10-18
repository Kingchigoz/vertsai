import Link from "next/link";
import { redirect } from "next/navigation";

import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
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
import { faceSide, type FaceGroup } from "@/lib/trading/calendar-stats";
import { CalendarMonth, type CalendarTradeView } from "@/components/app/CalendarMonth";
import { readDayReviewsAction } from "@/app/app/calendar/review-actions";
import { CalendarHeader, CalendarNoAccount } from "@/components/app/CalendarChrome";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { CalendarFirstRun } from "@/components/app/CalendarFirstRun";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { presenceTag } from "@/lib/presence-server";
import { requestedCalendarAccount } from "@/lib/calendar-account";
import { CalendarLayout } from "@/components/app/CalendarLayout";
import { CalendarToolbar } from "@/components/app/CalendarToolbar";
import { CalendarFaceOff, type FaceChip, type FaceSideView } from "@/components/app/CalendarFaceOff";
import { readCalendarFocus } from "@/lib/calendar-focus";
import { AppPage } from "@/components/layout/AppPage";

export const metadata = { title: "Calendar" };

const TABS = ["calendar", "stats"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS = [
  { id: "calendar", label: "Calendar" },
  { id: "stats", label: "Stats" },
] as const;

/* How many months before the month on show Stats offers to set it against. */
const STATS_WINDOW = 12;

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
 * shown partial. Stats reads the month on show and the month it is set against that way.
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
  const user = await getRequestSessionUser();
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

  /*
   * Nothing traded on this account yet (4i): the first run instead of an empty month, on either
   * tab, with the switcher so another account is one choice away. The traded span is one bounded
   * read; when it cannot be read, the page is drawn as usual rather than guessing.
   */
  const span = await readAccountTradedSpan(user.uid, account.id);
  if (span.status === "complete" && span.span === null) {
    return (
      <>
        <PresenceStamp tag={presenceTag(user.uid)} accounts />
        <AppPage className="py-6">
          <CalendarFirstRun
            variant="no-trades"
            accountName={account.name}
            addTradeHref={`/app/trades/new?account=${encodeURIComponent(account.id)}`}
            switcher={<CalendarAccountSelect accounts={accounts} account={account} href={href} />}
          />
        </AppPage>
      </>
    );
  }

  /* ── Stats ───────────────────────────────────────────────────────────────────── */

  if (tab === "stats") {
    /*
     * Redesign E (King approved 2026-10-14): the month on show set against one earlier month the
     * trader picks (`?against=YYYY-MM`, the month before by default). Two bounded reads, in
     * parallel: the two months' Trades, through the same paged reader as before (a month that
     * cannot be read completely is held back, never summarised). The account's traded span, read
     * above, sets how far back the month choices and the arrows go. The setups' names are read
     * only when a trade is filed under one.
     */
    const requestedAgainst = one(params.against);
    const against =
      isMonthKey(requestedAgainst) && requestedAgainst < month && requestedAgainst >= shiftMonth(month, -STATS_WINDOW)
        ? requestedAgainst
        : previousMonth;
    const againstBounds = monthBounds(against) ?? previousBounds;
    const spanRead = span;
    const [monthRead, againstRead] = await Promise.all([
      readMonthTrades(user.uid, account.id, bounds.from, bounds.to),
      readMonthTrades(user.uid, account.id, againstBounds.from, againstBounds.to),
    ]);
    const read = [monthRead, againstRead].flatMap((r) => (r.status === "complete" ? r.trades : []));
    const setupNames = read.some((t) => t.setup)
      ? new Map(
          (
            await listSetups(user.uid).catch((error: unknown) => {
              console.error("[calendar] setup names unavailable", error);
              return [];
            })
          ).map((setup) => [setup.id, setup.name]),
        )
      : new Map<string, string>();

    const sideOf = (key: string, r: typeof monthRead): FaceSideView => {
      const year = Number(key.slice(0, 4));
      const name = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));
      if (r.status !== "complete") {
        return { name, year, held: true, count: 0, netMinor: null, days: 0, green: null, winRate: null, profitFactor: null, noLosses: false, avgWinMinor: null, avgLossMinor: null, bestMinor: null, worstMinor: null, weekdays: [], sides: [], setups: [] };
      }
      const face = faceSide(key, r.trades, (id) => setupNames.get(id) ?? "Setup", { groups: r.groups, groupReadUnavailable: r.groupReadUnavailable });
      const s = face.stats;
      const group = (g: FaceGroup) => ({ key: g.key, label: g.label, netMinor: g.netPnlMinor, trades: g.trades, won: g.won });
      return {
        name,
        year,
        held: false,
        count: s.totals.trades,
        netMinor: s.totals.netPnlMinor,
        days: s.tradedDays,
        green: s.greenDays,
        winRate: s.winRate,
        profitFactor: s.profitFactor.status === "available" ? s.profitFactor.value : null,
        noLosses: s.profitFactor.status === "no-losses",
        avgWinMinor: s.avgWinMinor,
        avgLossMinor: s.avgLossMinor === null ? null : Math.abs(s.avgLossMinor),
        bestMinor: s.bestDay?.netPnlMinor ?? null,
        worstMinor: s.worstDay?.netPnlMinor ?? null,
        weekdays: face.weekdays.map(group),
        sides: face.sides.map(group),
        setups: face.setups.map(group),
      };
    };

    /*
     * How far back: the month choices cover the twelve months before the month on show, from the
     * account's first traded month; the back arrow stops when no earlier month is left to set
     * against; the forward arrow stops at the current month. When the span cannot be read, the
     * window is not narrowed and the back arrow is not stopped (nothing is guessed).
     */
    const first = spanRead.status === "complete" && spanRead.span ? monthOf(spanRead.span.first) : null;
    const current = monthOf(today) as string;
    const statsHref = (next: { month?: string; against?: string }) => {
      const query = new URLSearchParams({ tab: "stats", account: account.id, month: next.month ?? month });
      if (next.against) query.set("against", next.against);
      return `/app/calendar?${query}`;
    };
    const chips: FaceChip[] = [];
    for (let i = STATS_WINDOW; i >= 1; i -= 1) {
      const key = shiftMonth(month, -i);
      if (first && key < first) continue;
      const date = new Date(`${key}-01T00:00:00Z`);
      chips.push({
        key,
        short: MONTH_LABELS[date.getUTCMonth()],
        long: labelOf(`${key}-01`),
        year: date.getUTCFullYear(),
        href: statsHref({ against: key === previousMonth ? undefined : key }),
        on: key === against,
      });
    }
    /* Stepping keeps the chosen month while it is still earlier and inside the window. */
    const step = (to: string) => statsHref({ month: to, against: against < to && against >= shiftMonth(to, -STATS_WINDOW) && against !== shiftMonth(to, -1) ? against : undefined });
    const previousHref = first && previousMonth <= first ? null : step(previousMonth);
    const nextHref = month >= current ? null : step(shiftMonth(month, 1));

    return (
      <>
        <PresenceStamp tag={presenceTag(user.uid)} accounts />
        <AppPage className="flex flex-col gap-5 py-6">
          {header}
          <CalendarLayout tabs={tabs} activeTab="stats" toolbar={null}>
            <CalendarFaceOff
              currency={account.currency}
              main={sideOf(month, monthRead)}
              other={sideOf(against, againstRead)}
              chips={chips}
              previousHref={previousHref}
              nextHref={nextHref}
            />
          </CalendarLayout>
        </AppPage>
      </>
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

  /*
   * Codex: since the redesign a week counts this month's days only, so the leading and trailing
   * edge reads in readCalendarTrades are no longer shown anywhere and could be dropped.
   */
  const tradeReads = await readCalendarTrades(user.uid, account.id, tradeRanges);

  /* Days another surface (Insights) asked to point out in this month, if any: outlined, nothing more. */
  const focus = readCalendarFocus(params, month);

  const financials = buildCalendarFinancials(month, tradeReads);
  const tradeDataAvailable = financials.monthAvailable;
  const { days, totals } = financials;

  /*
   * Each day's own trades for the day panel, from the month already read: no further reads,
   * except the setups' names when any trade is filed under one. Times in the account's own zone.
   * Direction words as Trades shows them today (Long/Short; per-market words are noted in 4r).
   */
  const monthTrades = tradeReads.month.status === "complete" ? tradeReads.month.trades : [];
  const setupNames = monthTrades.some((t) => t.setup)
    ? new Map((await listSetups(user.uid).catch(() => [])).map((setup) => [setup.id, setup.name]))
    : new Map<string, string>();
  const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: account.timezone });
  const dayTrades: Record<string, CalendarTradeView[]> = {};
  for (const trade of [...monthTrades].sort((a, b) => a.openedAt.localeCompare(b.openedAt))) {
    if (!trade.tradingDay.startsWith(month)) continue;
    (dayTrades[trade.tradingDay] ??= []).push({
      id: trade.id,
      time: clock.format(new Date(trade.openedAt)),
      symbol: trade.symbol,
      side: `${trade.direction === "long" ? "Long" : "Short"}, ${trade.quantity} ${trade.quantityUnit}`,
      setup: trade.setup ? (setupNames.get(trade.setup.setupId) ?? "Setup") : null,
      netMinor: trade.netPnlMinor,
      href: `/app/trades/${encodeURIComponent(trade.id)}`,
    });
  }
  const latestTraded = Object.keys(dayTrades).sort().at(-1) ?? null;
  if (financials.monthAggregationFailed) {
    console.error("[calendar] month aggregation unavailable: unsafe or mixed-currency data");
  }
  if (financials.weekAggregationFailed) {
    console.error("[calendar] weekly aggregation unavailable: unsafe or mixed-currency data");
  }

  return (
    <>
      <PresenceStamp tag={presenceTag(user.uid)} accounts />
      <AppPage className="flex flex-col gap-5 py-6">
        {header}

        {!tradeDataAvailable ? (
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
          </div>
        ) : null}

        <CalendarLayout tabs={tabs} activeTab="calendar" toolbar={null}>
          <CalendarMonth
            month={month}
            today={today}
            weeks={grid.map((row) => row.map((cell) => cell.tradingDay))}
            days={Object.fromEntries([...days].map(([key, day]) => [key, { netMinor: day.netPnlMinor, trades: day.trades, winning: day.winning }]))}
            trades={dayTrades}
            currency={account.currency}
            available={tradeDataAvailable}
            monthNetMinor={totals.netPnlMinor}
            latestTraded={latestTraded}
            focusDay={focus.days[0] ?? null}
            tradesBase={`/app/trades?account=${encodeURIComponent(account.id)}`}
            readReviews={readDayReviewsAction.bind(null, account.id)}
            toolbar={<CalendarToolbar links={toolbarLinks} />}
            focusNote={
              focus.days.length ? (
                <p role="status" className="text-muted mb-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.8125rem]">
                  <span aria-hidden="true" className="ring-accent/70 size-3 rounded-[3px] ring-2 ring-inset" />
                  <span>Opened from your Insight.</span>
                  {focus.back ? (
                    <Link href={focus.back} className="text-accent-ink font-medium underline-offset-4 hover:underline">
                      Back to the Insight
                    </Link>
                  ) : null}
                </p>
              ) : null
            }
          />
        </CalendarLayout>
      </AppPage>
    </>
  );
}
