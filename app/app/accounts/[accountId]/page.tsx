import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CalendarClock, Pencil, Plus, Rows3, Sprout, Upload } from "lucide-react";

import { ACCOUNT_MENU_ROW } from "@/components/app/AccountActionsMenu";
import { AccountPro, type AccountRule, type MetricCards } from "@/components/app/AccountPro";
import { AccountRecentTrades } from "@/components/app/AccountRecentTrades";
import { ButtonLink } from "@/components/ui/Button";
import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { listSetups } from "@/lib/firestore/setups";
import { accountPerformanceTotals, listTradePage } from "@/lib/firestore/trades";
import { countAccountTradingDays, listAccountDays } from "@/lib/firestore/account-days";
import { accountGrossPnl, accountSetupPnl } from "@/lib/firestore/account-analytics";
import {
  cumulativeSeries,
  formatProfitFactor,
  profitFactor,
  ruleLevels,
  tradesInWeekOf,
  weekdayPerformance,
  type SetupResult,
} from "@/lib/trading/account-analytics";
import { accountTradingDaysState } from "@/lib/trading/account-days";
import { equityCurveNote, readEquityHistory } from "@/app/app/accounts/[accountId]/equity-history";
import { maxLossLine } from "@/app/app/accounts/[accountId]/max-loss-line";
import { topSetups } from "@/app/app/accounts/[accountId]/top-setups";
import { dailyLossLine } from "@/app/app/accounts/[accountId]/daily-loss-line";
import { computeTradingDay } from "@/lib/trading/trading-day";
import { rebuildAccountDaysAction } from "@/app/app/accounts/actions";
import {
  PROP_PHASE_LABELS,
  accountsDerivedFrom,
  canSeedFundedFrom,
  sourceAccountOf,
} from "@/lib/trading/accounts";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { formatCapital, formatMoney, formatPnl } from "@/lib/trading/money";
import {
  accountPerformance,
  formatWinRate,
  realisedCushion,
  targetProgress,
} from "@/lib/trading/performance";
import {
  ruleDetailRows,
  rulesDetailPresentation,
} from "@/lib/trading/evaluation-rules";
import {
  EQUITY_RANGES,
  equityCurve,
  withinRange,
  type EquityRange,
} from "@/lib/trading/account-equity";
import { formatDayBoundary } from "@/lib/trading/timezone";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";
import { accountStatusBadge } from "./status-label";

export const metadata = { title: "Account" };

/**
 * Account overview — what a trader opens when they click an account.
 *
 * It used to open the edit form, which asked someone to enter edit mode merely to read
 * a number. This is for understanding and using the account; editing is one click away
 * and account management lives entirely on that screen.
 *
 * ─── Nothing here is invented ──────────────────────────────────────────────────────
 *
 * Recent trades are real and come from the same reader and the same row component the
 * Trades workspace uses, so this page cannot drift from that one. Performance comes
 * from account-wide Firestore aggregations rather than whichever five Trades happen to
 * fit below it.
 *
 * ─── On the financial rule ─────────────────────────────────────────────────────────
 *
 * A single account has exactly one capitalKind, so performance can legitimately show
 * one figure — and the page states which kind of money that is, so "Net P&L" on an
 * evaluation is never mistaken for earnings. Cross-account views keep using the
 * segmented FinancialTotals type, which has no combined member.
 */

export default async function AccountOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ accountId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { accountId } = await params;
  const query = await searchParams;

  const user = await getRequestSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Faccounts%2F${accountId}`);

  const accounts = await listAccounts(user.uid);
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (!account) notFound();

  /*
   * Four independent reads. The figures are counted by Firestore across every trade the
   * account holds; the table below shows only the five most recent. The day rollups carry
   * the curve — the same documents the trading-day count already uses, so the chart is
   * drawn from history Vertsai already keeps rather than history invented for it.
   */
  const generation = account.dayRollupGeneration;
  const [recent, totals, storedTradingDays, history, setups] = await Promise.all([
    listTradePage(user.uid, { accountId: account.id, limit: 5 }),
    accountPerformanceTotals(user.uid, account.id),
    /* Null rather than nought if it cannot be read: nought is a claim about the trader. */
    generation
      ? countAccountTradingDays(user.uid, account.id, generation).catch(() => null)
      : Promise.resolve(null),
    /* Kept apart: no generation to read, a read that failed, and a read that returned. */
    readEquityHistory(generation, (published) => listAccountDays(user.uid, account.id, published)),
    /*
     * The trader's own names for their setups. A trade stores which setup it was and which
     * revision, never the label — a name they will reword should not be copied into ten
     * thousand documents — so the names are joined here for the five rows that show them.
     */
    listSetups(user.uid).catch(() => []),
  ]);

  const setupNames = new Map(setups.map((setup) => [setup.id, setup.name]));
  const series = history.status === "read" ? history.history : null;

  const summary = accountPerformance(account, totals);
  const source = sourceAccountOf(accounts, account);
  const derived = accountsDerivedFrom(accounts, account.id);
  const available = summary.totalsStatus === "available";

  const size =
    account.category === "prop" ? account.accountSizeMinor : account.startingBalanceMinor;
  const markets = account.markets.map((m) => MARKET_SPECS[m].label).join(", ");

  /* ── the curve ────────────────────────────────────────────────────────────── */

  const range = readRange(query.range);
  /*
   * The same days read as what the account is worth, or as what it has made. Withholding the
   * opening balance is the whole of the difference, so the two readings are the same
   * arithmetic and cannot disagree — and an account without an opening has only the second.
   */
  const basis = query.basis === "pnl" ? "pnl" : "balance";
  const full =
    series === null
      ? null
      : equityCurve(
          series.days.map((day) => ({
            tradingDay: day.tradingDay,
            netPnlMinor: day.netPnlMinor,
            trades: day.trades,
          })),
          basis === "pnl" ? null : summary.startingBalance,
          account.currency,
          series.truncated,
        );
  const curve = full === null ? null : withinRange(full, range);

  /* Said rather than drawn, where there is nothing honest to draw. */
  const curveNote = full?.financialComplete===false?`The curve stops at ${full.unavailableFrom}: financial coverage is incomplete. Later values are not connected across this gap.`:equityCurveNote(history.status, full !== null && full.points.length > 0);

  /* ── the figures ──────────────────────────────────────────────────────────── */

  const target = targetProgress(summary, account.rules);
  const cushion = realisedCushion(summary, account.rules);

  /* Said once, plainly, rather than left for a row of dashes to imply. */
  const metricsNote =
    summary.coverage?.status==="incomplete"?`${summary.coverage.knownIndividualTrades+summary.coverage.groupCoveredTrades} of ${summary.coverage.totalTrades} trades have financial coverage. Known subtotal: ${summary.coverage.knownSubtotalMinor===null?"unavailable":formatPnl({minor:summary.coverage.knownSubtotalMinor,currency:account.currency})}. Full net and current balance are unavailable.`:summary.coverage?.groupCount?`Lifetime net includes ${summary.coverage.groupCount} combined results. Individual outcome comparisons remain unavailable when their allocation is unknown.`:summary.totalsStatus === "unavailable"
      ? "Performance is unavailable right now. No trade totals or current balance have been assumed."
      : null;

  const dayState = accountTradingDaysState(
    available ? summary.trades : null,
    account.dayRollupGeneration != null,
    storedTradingDays,
  );
  const tradingDays = dayState.days;
  const needsDayRebuild =
    account.rules?.minTradingDays != null && dayState.status === "rebuild-required";

  /*
   * The daily loss limit's bar, measured against the one thing Vertsai actually holds.
   *
   * A firm checks this rule against equity through the day — open positions and the low the
   * account touched — and Vertsai stores neither. A bar drawn from closed trades can
   * therefore only ever understate it, so it is never used to say a trader is safe: it
   * shows ground already given away on the latest day that traded, and the line beneath it
   * says that is what it counts. Where the day made money the bar is empty, which is true.
   */
  const latestDay = series === null ? null : (series.days.at(-1) ?? null);
  /*
   * Usage is TODAY's realised loss, not the latest day that traded: the account's own trading
   * day for now, under its timezone and day boundary, the same rule every trade was filed by.
   */
  const today = (() => {
    try {
      return computeTradingDay(new Date(), account.timezone, account.dayBoundaryMinutes);
    } catch {
      return null;
    }
  })();
  const daily = dailyLossLine({
    days: series?.days ?? null,
    today,
    dailyLossLimitMinor: account.rules?.dailyLossLimitMinor ?? null,
    currency: account.currency,
  });
  const dailyShare = daily?.share;
  /*
   * The words come from ruleDetailRows, which already owns how a firm's rule is phrased and
   * is what the edit screen shows. Simple adds a bar, so all this contributes is the share
   * to fill it — never a second wording of the same rule, and never a second idea of what
   * the account has made.
   */
  const ruleRows = ruleDetailRows(account.rules, account.currency, {
    netPnlMinor: available && summary.netPnl ? summary.netPnl.minor : null,
    startingBalanceMinor: account.startingBalanceMinor,
    tradingDays,
    /* The daily limit is measured against one day, not the account's whole history. */
    latestDay,
  });

  const maxLossMinor = account.rules?.maxLossMinor ?? null;
  const usedOfCushion =
    cushion === null || maxLossMinor === null || maxLossMinor <= 0
      ? undefined
      : cushion.exceeded
        ? 1
        : clamp(1 - cushion.remaining.minor / maxLossMinor);

  const minDays = account.rules?.minTradingDays ?? null;
  const daysShare =
    minDays === null || minDays <= 0 || storedTradingDays === null
      ? undefined
      : clamp(storedTradingDays / minDays);

  /*
   * A rule Vertsai cannot measure gets no bar at all. The daily loss limit is the one that
   * matters: a firm measures it against equity through the day, including open positions
   * and the low the account touched, and Vertsai keeps neither — so a bar drawn from
   * realised closed-trade P&L would understate the rule a trader is most likely to be
   * removed for breaking. ruleDetailRows already says so; this declines to draw it.
   */
  const SHARES: Record<string, { share?: number; tone: "accent" | "warn" | "caution" }> = {
    "Profit target": { share: target?.share, tone: "accent" },
    "Maximum loss": { share: usedOfCushion, tone: "warn" },
    /* Amber, not red: it fills towards removal, but from a figure that cannot see all of it. */
    "Daily loss limit": { share: dailyShare, tone: "caution" },
    "Minimum trading days": { share: daysShare, tone: "accent" },
  };

  /*
   * The Evaluation Progress line under each bar, in the Pro reference's pattern, built only
   * from figures this page already holds. Nothing here recalculates a rule:
   *
   * - Profit target: what is left to make, from targetProgress, and its share.
   * - Maximum loss: the allowance used, from usedOfCushion, and the configured floor (see
   *   max-loss-line.ts for why it is never shown as a "remaining" share).
   * - Daily loss limit: Vertsai cannot see intraday equity, so it never claims what remains.
   *   It says what was realised on the latest traded day, and against how much of the limit.
   *
   * Where a figure cannot be read, the line says so in two words rather than inventing one.
   */
  const referenceLine: Record<string, string> = {};
  const money = (minor: number) => formatMoney({ minor, currency: account.currency });
  if (target) {
    referenceLine["Profit target"] = target.reached
      ? `Target reached (${target.percent}%)`
      : `${money(target.target.minor - target.made.minor)} to go (${target.percent}%)`;
  }
  const maxLoss = maxLossLine({
    usedOfCushion,
    cushion,
    maxLossMinor,
    /* The same floor the equity curve draws its Max Loss line at, from the same opening. */
    floorMinor:
      ruleLevels(account.rules, summary.startingBalance?.minor ?? null).find((level) => level.key === "max")
        ?.valueMinor ?? null,
    currency: account.currency,
  });
  if (maxLoss) {
    referenceLine["Maximum loss"] = maxLoss.line;
    SHARES["Maximum loss"] = { share: maxLoss.share, tone: "warn" };
  }
  if (daily) referenceLine["Daily loss limit"] = daily.line;

  const rules: AccountRule[] = ruleRows.map((row) => ({
    term: row.term,
    value: row.value,
    progress: row.progress,
    pending: row.pending,
    line: referenceLine[row.term] ?? (row.pending || !row.progress ? "Not tracked yet" : undefined),
    ...(SHARES[row.term] ?? { tone: "accent" as const }),
  }));

  const rulesPresentation = rulesDetailPresentation(account.capitalKind);

  /* ── details ──────────────────────────────────────────────────────────────── */

  const details: { term: string; value: string; tone?: "active" | "archived" }[] = [
    ...(account.category === "prop"
      ? [{ term: "Prop firm", value: account.propFirm ?? "—" }]
      : [{ term: "Broker", value: account.broker ?? "—" }]),
    {
      term: account.category === "prop" ? "Account size" : "Starting balance",
      value: size != null ? formatCapital({ minor: size, currency: account.currency }) : "—",
    },
    ...(account.phase ? [{ term: "Phase", value: PROP_PHASE_LABELS[account.phase] }] : []),
    { term: "Markets", value: markets },
    { term: "Currency", value: account.currency },
    { term: "Timezone", value: account.timezone },
    { term: "Trading day starts", value: formatDayBoundary(account.dayBoundaryMinutes) },
    {
      term: "Status",
      value: account.status === "archived" ? "Archived" : "Active",
      tone: account.status === "archived" ? "archived" : "active",
    },
  ];

  const facts = [
    size != null ? formatCapital({ minor: size, currency: account.currency }) : null,
    markets,
    account.currency,
  ].filter((fact): fact is string => fact !== null);

  /*
   * The parts both views show, worded once.
   *
   * The identity line, the five most recent trades, the overflow menu and the lineage are
   * the same facts whichever reading is on screen, so they are built here and handed to
   * whichever component renders. Building them twice is how two views of one account start
   * quietly saying different things — a label reworded on one and not the other, an action
   * that exists on Simple and not on Pro.
   */
  const status = accountStatusBadge(account);

  const recentTrades = (
    recent.trades.length === 0 ? (
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-1 pb-4">
        <p className="text-muted text-small">
          No trades recorded against this account yet. They appear here, newest first.
        </p>
        {account.status === "active" ? (
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/app/trades/new?account=${account.id}`} variant="secondary" size="sm" className="max-sm:h-11">
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
              Add the first one
            </ButtonLink>
            <ButtonLink href="/app/import-new" variant="ghost" size="sm" className="max-sm:h-11">
              Import from a broker
            </ButtonLink>
          </div>
        ) : null}
      </div>
    ) : (
      <AccountRecentTrades trades={recent.trades} setupNames={setupNames} />
    )
  );

  const accountActions = (
    <>
          {account.status === "active" ? (
            <Link href={`/app/trades/new?account=${account.id}`} className={ACCOUNT_MENU_ROW}>
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
              Add trade
            </Link>
          ) : null}
          <Link href="/app/import-new" className={ACCOUNT_MENU_ROW}>
            <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
            Import from a broker
          </Link>
          <Link href={`/app/trades?account=${account.id}`} className={ACCOUNT_MENU_ROW}>
            <Rows3 className="size-4" strokeWidth={2} aria-hidden="true" />
            View all trades
          </Link>
          <Link href={`/app/accounts/${account.id}/edit`} className={ACCOUNT_MENU_ROW}>
            <Pencil className="size-4" strokeWidth={2} aria-hidden="true" />
            Edit account
          </Link>
          {canSeedFundedFrom(account) ? (
            <Link href={`/app/accounts/new?from=${account.id}`} className={ACCOUNT_MENU_ROW}>
              <Sprout className="size-4" strokeWidth={2} aria-hidden="true" />
              Start funded account
            </Link>
          ) : null}
          {needsDayRebuild ? (
            <form action={rebuildAccountDaysAction}>
              <input type="hidden" name="accountId" value={account.id} />
              <button type="submit" className={ACCOUNT_MENU_ROW}>
                <CalendarClock className="size-4" strokeWidth={2} aria-hidden="true" />
                Count trading days
              </button>
            </form>
          ) : null}
        </>
  );

  /*
   * Where the account came from and what it led to, said in the header's own line rather
   * than as a panel of its own — the relationship is worth a click, not a row of height.
   */
  const lineageSection =
    source || derived.length > 0 || canSeedFundedFrom(account) ? (
      <p className="text-faint flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
        {source ? (
          <span>
            Came from{" "}
            <Link href={`/app/accounts/${source.id}`} className="text-muted hover:text-accent transition-colors duration-150">
              {source.name}
            </Link>
          </span>
        ) : null}
        {derived.length > 0 ? (
          <span>
            Led to{" "}
            {derived.map((child, index) => (
              <span key={child.id}>
                {index > 0 ? ", " : null}
                <Link href={`/app/accounts/${child.id}`} className="text-muted hover:text-accent transition-colors duration-150">
                  {child.name}
                </Link>
              </span>
            ))}
          </span>
        ) : null}
        {canSeedFundedFrom(account) && derived.length === 0 ? (
          <span>Passed, no funded account yet</span>
        ) : null}
      </p>
    ) : null;

  /* ── the dashboard's own reads ───────────────────────────────────────────── */

  /*
   * Both are aggregations over the canonical per-trade net result — the same field the
   * account totals already sum — so profit factor and the setup breakdown reconcile with
   * net P&L by construction rather than by agreement. Each fails closed to "unavailable".
   */
  const [gross, setupTotals] = await Promise.all([
      accountGrossPnl(user.uid, account.id),
      accountSetupPnl(
        user.uid,
        account.id,
        setups.filter((setup) => setup.status === "active").map((setup) => setup.id),
      ),
    ]);

    const factor =
      gross.status === "available" && available && summary.trades !== null
        ? profitFactor({
            grossProfitMinor: gross.grossProfitMinor,
            grossLossMinor: gross.grossLossMinor,
            trades: summary.trades,
          })
        : ({ status: "unavailable" } as const);

    const days = series?.days ?? [];
    const spark = cumulativeSeries(days);
    const thisWeek =
      days.length > 0 ? tradesInWeekOf(days, days[days.length - 1]!.tradingDay) : null;

    const setupRows: SetupResult[] =
      setupTotals.status === "available"
        ? setupTotals.rows.map((row) => ({
            setupId: row.setupId,
            name: setupNames.get(row.setupId) ?? "Untitled setup",
            netPnlMinor: row.netPnlMinor,
            trades: row.trades,
          }))
        : [];
    /* This panel's top five by signed net P&L; setupRows itself stays complete. */
    const top = topSetups(setupRows);

    /*
     * The last fortnight of counted trading days, real and shared by both cards that draw
     * a small bar shape from it — nothing here invents a second meaning for the same days.
     */
    const recentDayBars = days.length > 0 ? days.slice(-14).map((day) => day.trades) : null;

    const metrics: MetricCards = {
      balance: {
        value:
          summary.currentBalance !== null
            ? formatCapital({ minor: summary.currentBalance.minor, currency: account.currency })
            : available && summary.netPnl
              ? formatPnl(summary.netPnl)
              : "—",
        delta:
          available && summary.netPnl
            ? {
                text: `${formatPnl(summary.netPnl)}${percentOfOpening(summary)}`,
                tone:
                  summary.netPnl.minor === 0
                    ? "plain"
                    : summary.netPnl.minor > 0
                      ? "gain"
                      : "loss",
              }
            : null,
      },
      netPnl: {
        value: summary.netPnl ? formatPnl(summary.netPnl) : "—",
        tone:
          !summary.netPnl || summary.netPnl.minor === 0
            ? "plain"
            : summary.netPnl.minor > 0
              ? "gain"
              : "loss",
        sparkline: spark.length > 1 ? spark : null,
        deltaText: available ? openingPercent(summary) : null,
      },
      trades: {
        value: summary.trades === null ? "—" : String(summary.trades),
        bars: recentDayBars,
        caption: thisWeek !== null && thisWeek > 0 ? `+${thisWeek} this week` : null,
      },
      winRate: {
        value: formatWinRate(summary.winRate),
        share: summary.winRate.status === "available" ? summary.winRate.value : null,
      },
      profitFactor: {
        value: formatProfitFactor(factor),
        bars: recentDayBars,
      },
      target: target
        ? {
            value:
              summary.targetBalance === null
                ? "—"
                : formatCapital({ minor: summary.targetBalance.minor, currency: account.currency }),
            percentText: `${target.percent}%`,
            share: target.share,
            /*
             * The reference's words: what is still needed to reach the target balance, read
             * off targetProgress. An account below its opening balance still has a figure to
             * target; it is simply larger than the target itself.
             */
            belowText: target.reached
              ? "Target reached"
              : `${formatMoney({
                  minor: target.target.minor - target.made.minor,
                  currency: account.currency,
                })} to target`,
          }
        : null,
    };

  const theme = await workspaceTheme(user.uid);

  return (
    <WorkspaceBackdrop theme={theme}>
      <AccountPro
        accountId={account.id}
        /* The account's own name only: the prop firm is already a row in Account Details. */
        header={{ title: account.name, facts, status }}
        curve={curve}
        /*
         * Where the line sets off from, when the range shows the account from its first trading
         * day: the opening balance, or zero for net P&L. Otherwise the range starts mid-way and
         * the line simply begins at its first day.
         */
        curveOpening={
          curve && full && !full.truncated && curve.points.length > 0 && curve.points[0]?.tradingDay === full.points[0]?.tradingDay
            ? basis === "pnl" ? 0 : (summary.startingBalance?.minor ?? null)
            : null
        }
        curveNote={curveNote}
        range={range}
        basis={{ current: basis, switchable: summary.startingBalance !== null }}
        /*
         * Read from the same opening the curve is drawn from, so the lines land on it. The daily
         * loss limit is not drawn on the curve: it is shown in Evaluation Progress instead.
         */
        levels={ruleLevels(
          account.rules,
          basis === "pnl" ? null : (summary.startingBalance?.minor ?? null),
        ).filter((level) => level.key !== "daily")}
        currency={account.currency}
        metrics={metrics}
        metricsNote={metricsNote}
        weekdays={weekdayPerformance(days)}
        outcomes={{
          winning: summary.winning,
          losing: summary.losing,
          trades: available ? summary.trades : null,
        }}
        setups={{
          rows: top,
          other: null,
          unavailable: setupTotals.status === "unavailable"||setupRows.some(row=>row.netPnlMinor===null),
        }}
        rules={rulesPresentation ? rules : []}
        rulesTitle={rulesPresentation?.title ?? ""}
        details={details}
        hasTrades={recent.trades.length > 0}
        recent={recentTrades}
        actions={accountActions}
        lineage={lineageSection}
      />
    </WorkspaceBackdrop>
  );
}

/** The window the trader asked for, or the default. Anything unrecognised is ignored. */
function readRange(value: string | string[] | undefined): EquityRange {
  const raw = typeof value === "string" ? value : "";
  return (EQUITY_RANGES as readonly string[]).includes(raw) ? (raw as EquityRange) : "1M";
}

/**
 * Net P&L as a share of what the account opened with.
 *
 * Omitted rather than shown as nought where there is no opening balance to divide by —
 * a percentage against nothing is not a small change, it is not a change at all.
 */
function percentOfOpening(summary: ReturnType<typeof accountPerformance>): string {
  const percent = openingPercent(summary);
  return percent ? ` (${percent})` : "";
}

/**
 * The bare share, with no parenthesis and no amount beside it — for the Net P&L card,
 * which prints the amount once at the top and only needs the percentage beneath its
 * own sparkline. Null for exactly the same reason percentOfOpening returns "": no
 * opening balance recorded, or nothing yet to divide by it.
 */
function openingPercent(summary: ReturnType<typeof accountPerformance>): string | null {
  const opening = summary.startingBalance;
  if (opening === null || opening.minor === 0 || summary.netPnl === null) return null;
  const share = (summary.netPnl.minor / opening.minor) * 100;
  return `${share >= 0 ? "+" : ""}${share.toFixed(2)}%`;
}

/** A ratio, kept inside the box a bar can be drawn in. */
function clamp(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}
