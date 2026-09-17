import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  Pencil,
  Plus,
  Rows3,
  Sprout,
  Target,
  Trophy,
  Upload,
} from "lucide-react";

import { ACCOUNT_MENU_ROW } from "@/components/app/AccountActionsMenu";
import { AccountPro, type ProFigure } from "@/components/app/AccountPro";
import { AccountRecentTrades } from "@/components/app/AccountRecentTrades";
import { MiniColumns, Ring, Sparkline } from "@/components/app/AccountMicroCharts";
import { ButtonLink } from "@/components/ui/Button";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { listSetups } from "@/lib/firestore/setups";
import { accountPerformanceTotals, listTradePage } from "@/lib/firestore/trades";
import { countAccountTradingDays, listAccountDays } from "@/lib/firestore/account-days";
import { accountGrossPnl, accountSetupPnl } from "@/lib/firestore/account-analytics";
import {
  cumulativeSeries,
  formatProfitFactor,
  profitFactor,
  rankSetups,
  ruleLevels,
  tradesInWeekOf,
  weekdayPerformance,
  type SetupResult,
} from "@/lib/trading/account-analytics";
import { accountTradingDaysState } from "@/lib/trading/account-days";
import { rebuildAccountDaysAction } from "@/app/app/accounts/actions";
import {
  CAPITAL_KIND_MEANING,
  PROP_PHASE_LABELS,
  accountDisplayName,
  accountsDerivedFrom,
  canSeedFundedFrom,
  sourceAccountOf,
  type TradingAccount,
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
import {
  AccountSimple,
  type SimpleFigure,
  type SimpleRule,
} from "@/components/app/AccountSimple";
import { formatDayBoundary } from "@/lib/trading/timezone";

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

function LineageLink({ account }: { account: TradingAccount }) {
  return (
    <Link
      href={`/app/accounts/${account.id}`}
      className="group border-line hover:border-line-strong block rounded-lg border px-4 py-3 transition-colors duration-150"
    >
      <span className="group-hover:text-accent block text-body transition-colors duration-150">
        {account.name}
      </span>
      <span className="text-faint mt-1 block text-small">
        {account.phase ? PROP_PHASE_LABELS[account.phase] : "Cash account"}
      </span>
    </Link>
  );
}

export default async function AccountOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ accountId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { accountId } = await params;
  const query = await searchParams;

  const user = await getSessionUser();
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
  const [recent, totals, storedTradingDays, series, setups] = await Promise.all([
    listTradePage(user.uid, { accountId: account.id, limit: 5 }),
    accountPerformanceTotals(user.uid, account.id),
    /* Null rather than nought if it cannot be read: nought is a claim about the trader. */
    generation
      ? countAccountTradingDays(user.uid, account.id, generation).catch(() => null)
      : Promise.resolve(null),
    generation
      ? listAccountDays(user.uid, account.id, generation).catch(() => null)
      : Promise.resolve(null),
    /*
     * The trader's own names for their setups. A trade stores which setup it was and which
     * revision, never the label — a name they will reword should not be copied into ten
     * thousand documents — so the names are joined here for the five rows that show them.
     */
    listSetups(user.uid).catch(() => []),
  ]);

  const setupNames = new Map(setups.map((setup) => [setup.id, setup.name]));

  const summary = accountPerformance(account, totals);
  const source = sourceAccountOf(accounts, account);
  const derived = accountsDerivedFrom(accounts, account.id);
  const available = summary.totalsStatus === "available";

  const size =
    account.category === "prop" ? account.accountSizeMinor : account.startingBalanceMinor;
  const markets = account.markets.map((m) => MARKET_SPECS[m].label).join(", ");

  /* ── the curve ────────────────────────────────────────────────────────────── */

  const range = readRange(query.range);
  const view = query.view === "pro" ? "pro" : "simple";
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
          view === "pro" && basis === "pnl" ? null : summary.startingBalance,
          account.currency,
          series.truncated,
        );
  const curve = full === null ? null : withinRange(full, range);

  /* Said rather than drawn, where there is nothing honest to draw. */
  const curveNote =
    series === null
      ? "Vertsai has not counted this account's trading days yet, so there is no history to draw. It builds as you record trades."
      : full !== null && full.points.length === 0
        ? "Nothing to draw yet. The line starts on the first day this account records a closed trade."
        : "No trading days fall inside this range.";

  /* ── the figures ──────────────────────────────────────────────────────────── */

  const target = targetProgress(summary, account.rules);
  const cushion = realisedCushion(summary, account.rules);

  const figures: SimpleFigure[] = [];

  if (target) {
    figures.push({
      icon: Target,
      label: "Target balance",
      value:
        summary.targetBalance === null
          ? "—"
          : formatCapital({ minor: summary.targetBalance.minor, currency: account.currency }),
      share: target.share,
      /* The bar carries the proportion, so the words beside it need only carry the money. */
      aside: target.reached || target.behind ? undefined : `${target.percent}%`,
      note: target.reached
        ? "Target reached"
        : target.behind
          ? `${formatPnl(target.made)} — none of the target made yet`
          : `${formatMoney(target.made)} made`,
    });
  }

  figures.push({
    icon: ArrowLeftRight,
    label: "Net P&L",
    value: summary.netPnl ? formatPnl(summary.netPnl) : "—",
    tone: !summary.netPnl || summary.netPnl.minor === 0
      ? "plain"
      : summary.netPnl.minor > 0
        ? "gain"
        : "loss",
    note: available ? CAPITAL_KIND_MEANING[account.capitalKind] : null,
  });

  figures.push({
    icon: BarChart3,
    label: "Total trades",
    value: summary.trades === null ? "—" : String(summary.trades),
    note:
      storedTradingDays === null
        ? null
        : `across ${storedTradingDays} trading ${storedTradingDays === 1 ? "day" : "days"}`,
  });

  /*
   * Four states, and they are not the same fact. No trades at all, trades that all came
   * out flat, a rate Vertsai could not read, and a real percentage each mean something
   * different — and collapsing them into "0%" would state the one thing none of them says.
   */
  figures.push({
    icon: Trophy,
    label: "Win rate",
    value: formatWinRate(summary.winRate),
    share: summary.winRate.status === "available" ? summary.winRate.value : undefined,
    note:
      summary.winRate.status === "no-trades"
        ? "No trades yet, so the balance is what you started with."
        : summary.winRate.status === "all-breakeven"
          ? "So far every recorded Trade is breakeven."
          : summary.winRate.status === "unavailable"
            ? "Win rate is unavailable right now."
            : summary.winning !== null && summary.losing !== null
              ? `${summary.winning} won · ${summary.losing} lost`
              : null,
  });

  /* Said once, plainly, rather than left for a row of dashes to imply. */
  const figuresNote =
    summary.totalsStatus === "unavailable"
      ? "Performance is unavailable right now — no Trade totals or current balance have been assumed."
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
  const dailyLimitMinor = account.rules?.dailyLossLimitMinor ?? null;
  const realisedLossMinor =
    latestDay && latestDay.netPnlMinor < 0 ? -latestDay.netPnlMinor : 0;
  const dailyShare =
    latestDay === null || dailyLimitMinor === null || dailyLimitMinor <= 0
      ? undefined
      : clamp(realisedLossMinor / dailyLimitMinor);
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

  const rules: SimpleRule[] = ruleRows.map((row) => ({
    term: row.term,
    value: row.value,
    progress: row.progress,
    pending: row.pending,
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
  const status: { label: string; tone: "active" | "archived" } = {
    label: account.phase
      ? `${PROP_PHASE_LABELS[account.phase]}${account.status === "archived" ? "" : " — Active"}`
      : account.status === "archived"
        ? "Archived"
        : "Active",
    tone: account.status === "archived" ? "archived" : "active",
  };

  const recentTrades = (
    recent.trades.length === 0 ? (
          <div className="px-6 py-8">
            <p className="text-[1.0625rem] leading-snug">No trades yet.</p>
            <p className="text-muted mt-2.5 max-w-prose text-small">
              Trades recorded against this account will appear here, newest first, with
              execution quality kept separate from whether they made money.
            </p>
            {account.status === "active" ? (
              <div className="mt-6 flex flex-wrap gap-3">
                <ButtonLink href={`/app/trades/new?account=${account.id}`} variant="secondary" size="sm">
                  <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                  Add the first one
                </ButtonLink>
                <ButtonLink href="/app/trades/import" variant="ghost" size="sm">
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
          <Link href="/app/trades/import" className={ACCOUNT_MENU_ROW}>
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

  const lineageSection = (
    source || derived.length > 0 || canSeedFundedFrom(account) ? (
          <section className="border-line bg-surface rounded-2xl border px-6 py-5">
            <h2 className="text-[1.0625rem] leading-tight font-normal">Lineage</h2>

            {source ? (
              <div className="mt-4">
                <p className="label text-faint">Came from</p>
                <div className="mt-2.5">
                  <LineageLink account={source} />
                </div>
              </div>
            ) : null}

            {derived.length > 0 ? (
              <div className="mt-5">
                <p className="label text-faint">Led to</p>
                <div className="mt-2.5 space-y-2">
                  {derived.map((child) => (
                    <LineageLink key={child.id} account={child} />
                  ))}
                </div>
              </div>
            ) : null}

            {canSeedFundedFrom(account) && derived.length === 0 ? (
              <p className="text-muted mt-4 text-small">
                This evaluation passed and has not led to a funded account yet.
              </p>
            ) : null}

            <p className="text-faint mt-5 text-small">
              Separate accounts with separate histories. Nothing was moved between them.
            </p>
          </section>
        ) : null
  );

  /* ── Pro ──────────────────────────────────────────────────────────────────── */

  if (view === "pro") {
    /*
     * Two reads Simple has no use for, so they are only made when Pro is asked for.
     *
     * Both are aggregations over the canonical per-trade net result — the same field the
     * account totals already sum — so profit factor and the setup breakdown reconcile with
     * net P&L by construction rather than by agreement. Each fails closed to "unavailable",
     * and Pro draws that differently from nought.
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
    const ranked = rankSetups(setupRows, 5);

    const proFigures: ProFigure[] = [
      {
        label: "Current balance",
        value:
          summary.currentBalance !== null
            ? formatCapital({ minor: summary.currentBalance.minor, currency: account.currency })
            : available && summary.netPnl
              ? formatPnl(summary.netPnl)
              : "—",
        note:
          available && summary.netPnl
            ? `${formatPnl(summary.netPnl)}${percentOfOpening(summary)}`
            : null,
        noteTone:
          !available || !summary.netPnl || summary.netPnl.minor === 0
            ? undefined
            : summary.netPnl.minor > 0
              ? "gain"
              : "loss",
      },
      {
        label: "Net P&L",
        value: summary.netPnl ? formatPnl(summary.netPnl) : "—",
        tone:
          !summary.netPnl || summary.netPnl.minor === 0
            ? "plain"
            : summary.netPnl.minor > 0
              ? "gain"
              : "loss",
        note: available ? CAPITAL_KIND_MEANING[account.capitalKind] : null,
        visual:
          spark.length > 1 ? (
            <Sparkline
              series={spark}
              tone={
                !summary.netPnl || summary.netPnl.minor === 0
                  ? "plain"
                  : summary.netPnl.minor > 0
                    ? "gain"
                    : "loss"
              }
              className="w-20"
            />
          ) : undefined,
      },
      {
        label: "Total trades",
        value: summary.trades === null ? "—" : String(summary.trades),
        note:
          thisWeek === null
            ? storedTradingDays === null
              ? null
              : `across ${storedTradingDays} trading ${storedTradingDays === 1 ? "day" : "days"}`
            : `${thisWeek} this week`,
        /* The last fortnight of counted days, so the column is a fortnight and says so. */
        visual:
          days.length > 0 ? (
            <MiniColumns values={days.slice(-14).map((day) => day.trades)} className="w-20" />
          ) : undefined,
      },
      {
        label: "Win rate",
        value: formatWinRate(summary.winRate),
        note:
          summary.winning !== null && summary.losing !== null
            ? `${summary.winning} won · ${summary.losing} lost`
            : null,
        visual: (
          <Ring size={40} share={summary.winRate.status === "available" ? summary.winRate.value : null} />
        ),
      },
      {
        label: "Profit factor",
        value: formatProfitFactor(factor),
        note:
          factor.status === "available"
            ? `${formatMoney({ minor: factor.grossProfitMinor, currency: account.currency })} won of ${formatMoney({ minor: factor.grossProfitMinor + factor.grossLossMinor, currency: account.currency })} moved`
            : factor.status === "no-losses"
              ? "No losing trades yet, so there is nothing to divide by."
              : factor.status === "no-trades"
                ? "No trades yet."
                : "Unavailable right now.",
        /*
         * The share of everything that moved which was won. It is the same two figures the
         * factor is made of, which is why it can sit beside it without disagreeing.
         */
        visual: (
          <Ring
            share={
              factor.status === "available"
                ? factor.grossProfitMinor / (factor.grossProfitMinor + factor.grossLossMinor)
                : factor.status === "no-losses"
                  ? 1
                  : null
            }
          />
        ),
      },
      ...(target
        ? [
            {
              label: "Target balance",
              value:
                summary.targetBalance === null
                  ? "—"
                  : formatCapital({ minor: summary.targetBalance.minor, currency: account.currency }),
              note: target.reached
                ? "Target reached"
                : target.behind
                  ? `${formatPnl(target.made)} made`
                  : `${formatMoney(target.made)} of ${formatMoney(target.target)}`,
              bar: { share: target.share, tone: "accent" as const },
            } satisfies ProFigure,
          ]
        : []),
    ];

    return (
      <AccountPro
        accountId={account.id}
        header={{ title: accountDisplayName(account), facts, status }}
        curve={curve}
        curveNote={curveNote}
        range={range}
        basis={{ current: basis, switchable: summary.startingBalance !== null }}
        /* Read from the same opening the curve is drawn from, so the lines land on it. */
        levels={ruleLevels(
          account.rules,
          basis === "pnl" ? null : (summary.startingBalance?.minor ?? null),
        )}
        currency={account.currency}
        figures={proFigures}
        figuresNote={figuresNote}
        weekdays={weekdayPerformance(days)}
        outcomes={{
          winning: summary.winning,
          losing: summary.losing,
          trades: available ? summary.trades : null,
        }}
        setups={{
          rows: ranked.shown,
          other: ranked.other,
          unavailable: setupTotals.status === "unavailable",
        }}
        rules={rulesPresentation ? rules : []}
        rulesTitle={rulesPresentation?.title ?? ""}
        rulesNote={
          rules.length === 0 ? null : needsDayRebuild ? null : (rulesPresentation?.configuredDescription ?? null)
        }
        details={details}
        hasTrades={recent.trades.length > 0}
        recent={recentTrades}
        actions={accountActions}
        lineage={lineageSection}
      />
    );
  }

  return (
    <AccountSimple
      accountId={account.id}
      title={accountDisplayName(account)}
      facts={facts}
      status={status}
      headline={{
        label: summary.currentBalance === null ? "Realised P&L" : "Current balance",
        value:
          summary.currentBalance !== null
            ? formatCapital({ minor: summary.currentBalance.minor, currency: account.currency })
            : available && summary.netPnl
              ? formatPnl(summary.netPnl)
              : "—",
        deltaValue:
          summary.currentBalance !== null && available && summary.netPnl
            ? `${formatPnl(summary.netPnl)}${percentOfOpening(summary)}`
            : null,
        deltaTone:
          !available || !summary.netPnl || summary.netPnl.minor === 0
            ? "plain"
            : summary.netPnl.minor > 0
              ? "gain"
              : "loss",
      }}
      curve={curve}
      range={range}
      curveNote={curveNote}
      figures={figures}
      figuresNote={figuresNote}
      rules={rulesPresentation ? rules : []}
      rulesTitle={rulesPresentation?.title ?? ""}
      rulesNote={
        rules.length === 0
          ? null
          : needsDayRebuild
            ? null
            : (rulesPresentation?.configuredDescription ?? null)
      }
      details={details}
      hasTrades={recent.trades.length > 0}
      recent={recentTrades}
      actions={accountActions}
      lineage={lineageSection}
    />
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
  const opening = summary.startingBalance;
  if (opening === null || opening.minor === 0 || summary.netPnl === null) return "";
  const share = (summary.netPnl.minor / opening.minor) * 100;
  return ` (${share >= 0 ? "+" : ""}${share.toFixed(2)}%)`;
}

/** A ratio, kept inside the box a bar can be drawn in. */
function clamp(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}
