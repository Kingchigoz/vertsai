import { redirect } from "next/navigation";

import {
  HomeDashboard,
  type HomeAccount,
  type HomeDashboardData,
  type HomeFocus,
  type HomeTodayTrade,
  type HomeWeek,
  type HomeWorth,
} from "@/components/app/home/HomeDashboard";
import { HomeFirstRun } from "@/components/app/home/HomeFirstRun";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { SupportAdminButton } from "@/components/app/support/SupportAdminButton";
import { AppPage } from "@/components/layout/AppPage";
import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { readMonthTrades } from "@/lib/firestore/calendar-month";
import { getDisplayNamePreference } from "@/lib/firestore/preferences";
import { readDayReviews } from "@/lib/server/day-reviews";
import { getCoachProfile } from "@/lib/firestore/coach";
import { decideDayNote } from "@/lib/home/day-note";
import { dayNoteAllowanceSpent, homeDayFacts, readDayNoteDoc } from "@/lib/home/day-note-store";
import { insightsModelConfigured } from "@/lib/insights/provider";
import type { DayNoteView } from "@/components/app/home/DayNote";
import { listSetups } from "@/lib/firestore/setups";
import { accountTotalsFor, listTradePage } from "@/lib/firestore/trades";
import { currentFocus } from "@/lib/development/store";
import {
  PROGRESS_LABEL,
  countSentence,
  ruleCopy,
  trackView,
} from "@/lib/development/view";
import { resolveInsightScope, scopeParam } from "@/lib/insights/scope";
import { currentStoredInsights } from "@/lib/insights/store";
import { interpretationVersion } from "@/lib/insights/interpret";
import { insightsView } from "@/lib/insights/view";
import { presenceTag } from "@/lib/presence-server";
import {
  isMonthKey,
  monthBounds,
  monthOf,
  shiftMonth,
} from "@/lib/trading/calendar";
import { monthStats } from "@/lib/trading/calendar-stats";
import { formatMoney, formatPnl } from "@/lib/trading/money";
import { onboardingStage } from "@/lib/trading/onboarding";
import { accountPerformance, targetProgress } from "@/lib/trading/performance";
import { computeTradingDay } from "@/lib/trading/trading-day";
import type { TradingAccount } from "@/lib/trading/accounts";

export const metadata = { title: "Home" };

/* How many accounts Home lists before pointing at Accounts. */
const SHOWN_ACCOUNTS = 4;

/**
 * Home: where a session lands.
 *
 * Before there is anything to show (no account, or an account with no trades), the way in
 * (4n, HomeFirstRun): the greeting, the one next action, and a labelled example of the product's
 * order. Once there are trades, design D "the calendar leads" (4o, King approved 2026-10-13):
 * King decided P&L leads, because traders open Home to see their profit or loss.
 *
 * ─── Which account ─────────────────────────────────────────────────────────────────
 *
 * Every figure on the calendar and in Today is money, and money is never added across
 * currencies, so Home reads one account: `?account=` when it is the trader's own, otherwise the
 * account of their most recent trade (the one they are trading now). The Accounts tile lists every
 * active account on its own, each in its own currency. Codex: King has not yet chosen between this
 * and a switcher like Calendar's.
 *
 * ─── What a visit reads ────────────────────────────────────────────────────────────
 *
 * The accounts, one trade (is there any history, and whose), the saved name; then, in parallel:
 * the month on show through the Calendar's own paged reader (a month not read completely shows no
 * figures), today's trades the same way when today is in another month, each account's totals
 * (the same calculation Accounts uses), the current Development focus (stored, not re-evaluated),
 * and the stored Insights report only when it is still current (never computed or worded here, so
 * opening Home costs no generation). Then each of today's trades' review, bounded, and setup
 * names only when a trade is filed under one.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  /* The layout has already rejected an unauthenticated request; this guard keeps the uid defined. */
  const user = await getRequestSessionUser();
  if (!user) redirect("/login");
  const params = await searchParams;
  const one = (v: string | string[] | undefined) =>
    Array.isArray(v) ? (v[0] ?? "") : (v ?? "");

  const [accounts, firstPage, displayName] = await Promise.all([
    listAccounts(user.uid),
    /* One record answers "is there any history", and whose it is; a count would read the lot. */
    listTradePage(user.uid, { limit: 1 }),
    /* The name set in Settings, if any; otherwise the name from how they signed in. */
    getDisplayNamePreference(user.uid),
  ]);
  const firstName = (displayName ?? user.name)?.trim().split(/\s+/)[0] ?? null;
  const stage = onboardingStage({
    hasAccounts: accounts.length > 0,
    hasTrades: firstPage.trades.length > 0,
  });

  if (stage !== "underway") {
    return (
      <AppPage className="py-6">
        <SupportAdminButton />
        {/* Home is where a session lands, so the first loading screen after it already knows whether there is an account (lib/presence). */}
        <PresenceStamp
          tag={presenceTag(user.uid)}
          accounts={accounts.length > 0}
        />
        <HomeFirstRun firstName={firstName} stage={stage} tag={presenceTag(user.uid)} />
      </AppPage>
    );
  }

  const latest = firstPage.trades[0]!;
  const account =
    accounts.find((a) => a.id === one(params.account)) ??
    accounts.find((a) => a.id === latest.accountId) ??
    accounts[0]!;
  const today = computeTradingDay(
    new Date(),
    account.timezone,
    account.dayBoundaryMinutes,
  );
  const current = monthOf(today)!;
  const month =
    isMonthKey(one(params.month)) && one(params.month) <= current
      ? one(params.month)
      : current;
  const bounds = monthBounds(month)!;
  /* The account on show first, then the rest in the order Accounts lists them. */
  const active = accounts
    .filter((a) => a.status === "active")
    .sort((a, b) => Number(b.id === account.id) - Number(a.id === account.id));
  const scope = resolveInsightScope("", accounts);

  const [monthRead, todayRead, totals, focus, insights, coachProfile] = await Promise.all([
    readMonthTrades(user.uid, account.id, bounds.from, bounds.to),
    month === current
      ? null
      : readMonthTrades(user.uid, account.id, today, today),
    accountTotalsFor(
      user.uid,
      active.map((a) => a.id),
    ),
    currentFocus(user.uid).catch(() => null),
    scope ? currentStoredInsights(user.uid, scope, accounts) : null,
    getCoachProfile(user.uid).catch(() => null),
  ]);
  const todayTrades = (() => {
    const read = todayRead ?? monthRead;
    return read.status === "complete"
      ? read.trades
          .filter((t) => t.tradingDay === today)
          .sort((a, b) => a.openedAt.localeCompare(b.openedAt))
      : null;
  })();

  /* Today's reviews (the trader's own answer, never inferred) and setup names, bounded. */
  const [reviews, setupNames] = await Promise.all([
    readDayReviews(user.uid, todayTrades ?? []).catch(() => null),
    (todayTrades ?? []).some((t) => t.setup)
      ? listSetups(user.uid)
          .then((list) => new Map(list.map((s) => [s.id, s.name])))
          .catch(() => new Map<string, string>())
      : new Map<string, string>(),
  ]);

  /*
   * The coach's note on today (handoff 4ac): shown at once when already written for exactly
   * today's facts; otherwise asked for once by the Today panel, and only where it could be
   * written. Opening Home never generates anything by itself on the server.
   */
  const dayFacts =
    reviews && todayTrades && todayTrades.length
      ? homeDayFacts({ trades: todayTrades, timezone: account.timezone, setupNames, reviews, profile: coachProfile, focus })
      : null;
  const dayNote: DayNoteView | null = await (async () => {
    if (!dayFacts) return null;
    const coachName = dayFacts.facts.coach.name;
    const stored = await readDayNoteDoc(user.uid, account.id, today);
    const decided = decideDayNote(stored, dayFacts.version, 0, new Date());
    if (decided.kind === "cached") return { coachName, text: decided.text, request: null };
    if (decided.kind !== "reserve" || !insightsModelConfigured() || (await dayNoteAllowanceSpent(user.uid))) return null;
    return { coachName, text: null, request: { accountId: account.id, day: today, version: dayFacts.version } };
  })();

  const homeHref = (next: { month?: string }) => {
    const query = new URLSearchParams();
    if (one(params.account) === account.id) query.set("account", account.id);
    if (next.month && next.month !== current) query.set("month", next.month);
    const search = query.toString();
    return search ? `/app?${search}` : "/app";
  };

  const data: HomeDashboardData = {
    firstName,
    dateLabel: new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(new Date(`${today}T00:00:00Z`)),
    currency: account.currency,
    accountName: account.name,
    month: monthView(month, monthRead, today, homeHref, current, account),
    today: {
      trades: reviews && todayTrades
        ? todayTrades.map((t) => todayTrade(t, account, setupNames, reviews))
        : [],
      available: todayTrades !== null && reviews !== null,
    },
    dayNote,
    focus: focusView(focus),
    worth:
      scope && insights
        ? worthView(insights, accounts, scopeParam(scope))
        : null,
    accounts: active
      .slice(0, SHOWN_ACCOUNTS)
      .map((a) =>
        accountView(a, totals.get(a.id) ?? { status: "unavailable" }),
      ),
    moreAccounts: Math.max(0, active.length - SHOWN_ACCOUNTS),
  };

  return (
    <AppPage className="py-6">
      <SupportAdminButton />
      <PresenceStamp tag={presenceTag(user.uid)} accounts />
      <HomeDashboard data={data} />
    </AppPage>
  );
}

type MonthRead = Awaited<ReturnType<typeof readMonthTrades>>;
type Trade = Extract<MonthRead, { status: "complete" }>["trades"][number];

/* The month, Monday first; a week's total counts this month's days only, so the weeks add up to the month. */
function monthView(
  month: string,
  read: MonthRead,
  today: string,
  href: (next: { month?: string }) => string,
  current: string,
  account: TradingAccount,
): HomeDashboardData["month"] {
  const stats =
    read.status === "complete"
      ? monthStats(month, read.trades, {
          groups: read.groups,
          groupReadUnavailable: read.groupReadUnavailable,
        })
      : null;
  const [year, index] = month.split("-").map(Number) as [number, number];
  const length = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(year, index - 1, 1)).getUTCDay() + 6) % 7;
  const dayLabel = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const cells: HomeWeek["days"][number][] = Array.from(
    { length: lead },
    () => null,
  );
  for (let day = 1; day <= length; day += 1) {
    const key = `${month}-${String(day).padStart(2, "0")}`;
    const agg = stats?.days.get(key);
    cells.push({
      day,
      netMinor: agg ? agg.netPnlMinor : null,
      trades: agg?.trades ?? 0,
      today: key === today,
      future: key > today,
      label: dayLabel.format(new Date(`${key}T00:00:00Z`)),
    });
  }
  while (cells.length % 7) cells.push(null);
  const weeks: HomeWeek[] = Array.from({ length: cells.length / 7 }, (_, i) => {
    const days = cells.slice(i * 7, i * 7 + 7);
    const traded = days.filter((c) => c && c.trades > 0);
    return {
      days,
      started: days.some((c) => c && !c.future),
      traded: traded.length > 0,
      totalMinor: traded.some((c) => c!.netMinor === null)
        ? null
        : traded.reduce((s, c) => s + c!.netMinor!, 0),
    };
  });
  const calendarQuery = new URLSearchParams({ account: account.id, month });
  return {
    label: new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${month}-01T00:00:00Z`)),
    previousHref: href({ month: shiftMonth(month, -1) }),
    nextHref: month >= current ? null : href({ month: shiftMonth(month, 1) }),
    available: stats !== null,
    netMinor: stats ? stats.totals.netPnlMinor : null,
    tradedDays: stats?.tradedDays ?? 0,
    greenDays: stats?.greenDays ?? null,
    weeks,
    calendarHref: `/app/calendar?${calendarQuery}`,
  };
}

function todayTrade(
  t: Trade,
  account: TradingAccount,
  setups: Map<string, string>,
  reviews: Map<string, "yes" | "partly" | "no" | null>,
): HomeTodayTrade {
  const clock = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: account.timezone,
  });
  return {
    id: t.id,
    time: clock.format(new Date(t.openedAt)),
    symbol: t.symbol,
    /* Direction words as Trades shows them today (Long/Short; per-market words are noted in 4r). */
    side: `${t.direction === "long" ? "Long" : "Short"}, ${t.quantity} ${t.quantityUnit}`,
    setup: t.setup ? (setups.get(t.setup.setupId) ?? "Setup") : null,
    netMinor: t.netPnlMinor,
    reviewed: (reviews.get(t.id) ?? null) !== null,
    href: `/app/trades/${encodeURIComponent(t.id)}`,
  };
}

/* The focus as Development counts it from trades: its behaviour, progress and latest situations. */
function focusView(
  focus: Awaited<ReturnType<typeof currentFocus>>,
): HomeFocus | null {
  if (!focus) return null;
  const track = trackView(focus, focus.evaluation);
  const marks = [...track.start, ...track.since].slice(-10).map((m) => m.state);
  const tracked = focus.evaluation?.tracked;
  return {
    behaviour: ruleCopy(focus.rule).behaviour,
    progress:
      focus.status === "paused"
        ? "Paused"
        : PROGRESS_LABEL[focus.evaluation?.progress ?? "building"],
    marks,
    sentence:
      tracked && tracked.situations > 0
        ? countSentence(focus.rule, tracked.followed, tracked.situations)
        : null,
  };
}

/* Insights' first "Worth a look" finding, as Insights shows it. */
function worthView(
  stored: NonNullable<Awaited<ReturnType<typeof currentStoredInsights>>>,
  accounts: readonly TradingAccount[],
  scope: string,
): HomeWorth | null {
  const report = stored.report;
  const worded =
    stored.interpretation &&
    stored.interpretation.version === interpretationVersion(report) &&
    stored.interpretation.status === "ready"
      ? stored.interpretation.items
      : {};
  const view = insightsView(
    report,
    worded ?? {},
    Object.fromEntries(accounts.map((a) => [a.id, a.name])),
    stored.hadPrevious,
  );
  const found = view.all.find((i) => i.group === "Worth a look");
  if (!found) return null;
  const bars: HomeWorth["bars"] = [];
  const tone = (n: number, other: number, unit: "money" | "rate") =>
    unit === "money" ? n >= 0 : n >= other;
  if (found.bars && found.comparedWith) {
    const { unit, currency, subject, baseline } = found.bars;
    const show = (n: number) =>
      unit === "rate"
        ? `${Math.round(n * 100)}%`
        : currency
          ? formatPnl({ minor: n, currency }).replace("-", "−")
          : String(n);
    const scale = Math.max(Math.abs(subject), Math.abs(baseline)) || 1;
    bars.push({
      label: found.subjectLabel,
      value: show(subject),
      share: Math.abs(subject) / scale,
      good: tone(subject, baseline, unit),
    });
    bars.push({
      label: found.comparedWith,
      value: show(baseline),
      share: Math.abs(baseline) / scale,
      good: tone(baseline, subject, unit),
    });
  } else if (found.accounts.length) {
    /* Seen in several accounts: each account's own figure for the finding's group, never combined. */
    /* Their currencies can differ, so no shared bar: each account's pair, as text. */
    for (const a of found.accounts.slice(0, 3))
      bars.push({
        label: a.name,
        value: a.subject,
        against: a.baseline,
        share: 0,
        good: tone(a.subjectValue, a.baselineValue, a.unit),
      });
  }
  const strength = found.confidence === "strong" ? "Strong" : "Moderate";
  return {
    title: found.title,
    observation: found.observation,
    line: `${found.compare ? `${found.compare.metric}. ` : ""}${strength} evidence, ${found.sample.replace(/\.$/, "")}.`,
    bars,
    href: `/app/insights?${new URLSearchParams({ account: scope, insight: found.id })}`,
  };
}

function accountView(
  account: TradingAccount,
  totals: Parameters<typeof accountPerformance>[1],
): HomeAccount {
  const performance = accountPerformance(account, totals);
  const progress =
    account.capitalKind === "evaluation"
      ? targetProgress(performance, account.rules)
      : null;
  return {
    id: account.id,
    name: account.name,
    balance: performance.currentBalance
      ? formatMoney(performance.currentBalance)
      : null,
    target: progress
      ? {
          percent: progress.percent,
          line: `${formatMoney({ minor: Math.max(progress.made.minor, 0), currency: progress.made.currency })} of the ${formatMoney(progress.target)} profit target`,
        }
      : null,
  };
}
