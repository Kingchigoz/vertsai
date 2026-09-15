import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  CornerDownRight,
  GitBranch,
  LineChart,
  Plus,
  Target,
} from "lucide-react";

import { CapitalKindBadge, PhaseBadge } from "@/components/app/CapitalKindBadge";
import { DashPanel, Stat } from "@/components/app/DashPanel";
import { TradeTable } from "@/components/app/TradeTable";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { accountPerformanceTotals, listTradePage } from "@/lib/firestore/trades";
import { countAccountTradingDays } from "@/lib/firestore/account-days";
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
import { formatCapital, formatPnl } from "@/lib/trading/money";
import { accountPerformance, formatWinRate } from "@/lib/trading/performance";
import {
  ruleDetailRows,
  rulesDetailPresentation,
} from "@/lib/trading/evaluation-rules";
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
}: {
  params: Promise<{ accountId: string }>;
}) {
  const { accountId } = await params;

  const user = await getSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Faccounts%2F${accountId}`);

  const accounts = await listAccounts(user.uid);
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (!account) notFound();

  /*
   * Two independent reads, on purpose. The table below shows the five most recent
   * trades; the figures above are counted by Firestore across every trade this account
   * holds. The recent-trade cursor is used only to say whether more exist; this page
   * links to the full Trades workspace instead of paging in place.
   */
  const [recent, totals, storedTradingDays] = await Promise.all([
    listTradePage(user.uid, { accountId: account.id, limit: 5 }),
    accountPerformanceTotals(user.uid, account.id),
    /* Null rather than nought if it cannot be read: nought is a claim about the trader. */
    account.dayRollupGeneration
      ? countAccountTradingDays(
          user.uid,
          account.id,
          account.dayRollupGeneration,
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  const summary = accountPerformance(account, totals);

  const source = sourceAccountOf(accounts, account);
  const derived = accountsDerivedFrom(accounts, account.id);

  const size =
    account.category === "prop" ? account.accountSizeMinor : account.startingBalanceMinor;
  const markets = account.markets.map((m) => MARKET_SPECS[m].label).join(", ");

  const DETAILS: { term: string; value: string }[] = [
    ...(account.category === "prop"
      ? [{ term: "Prop firm", value: account.propFirm ?? "—" }]
      : [{ term: "Broker", value: account.broker ?? "—" }]),
    {
      term: account.category === "prop" ? "Account size" : "Starting balance",
      value: size != null ? formatCapital({ minor: size, currency: account.currency }) : "—",
    },
    ...(account.phase
      ? [{ term: "Phase", value: PROP_PHASE_LABELS[account.phase] }]
      : []),
    { term: "Markets", value: markets },
    { term: "Currency", value: account.currency },
    { term: "Timezone", value: account.timezone },
    { term: "Trading day starts", value: formatDayBoundary(account.dayBoundaryMinutes) },
    { term: "Status", value: account.status === "archived" ? "Archived" : "Active" },
  ];

  /* Firm rules share the account's canonical realised Performance where that is enough. */
  const rulesPresentation = rulesDetailPresentation(account.capitalKind);

  const dayState = accountTradingDaysState(
    summary.totalsStatus === "available" ? summary.trades : null,
    account.dayRollupGeneration != null,
    storedTradingDays,
  );
  const tradingDays = dayState.days;
  const needsDayRebuild =
    account.rules?.minTradingDays != null &&
    dayState.status === "rebuild-required";

  const ruleRows = ruleDetailRows(account.rules, account.currency, {
    netPnlMinor: summary.totalsStatus === "available" ? summary.netPnl.minor : null,
    startingBalanceMinor: account.startingBalanceMinor,
    tradingDays,
  });

  return (
    <div className="mx-auto w-full max-w-[1200px] pb-4">
      {/* ───────────────────────────────────────────────────────────── identity ── */}
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link
            href="/app/accounts"
            className="hover:text-text transition-colors duration-150"
          >
            Accounts
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">
            ›
          </span>
          {account.name}
        </SectionLabel>

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            {accountDisplayName(account)}
          </h1>
          <CapitalKindBadge capitalKind={account.capitalKind} />
          {account.phase ? <PhaseBadge phase={account.phase} /> : null}
          {account.status === "archived" ? (
            <span className="label border-line text-faint rounded-full border px-2.5 py-1">
              Archived
            </span>
          ) : null}
        </div>

        <p className="text-muted mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-body">
          {size != null ? (
            <>
              <span>{formatCapital({ minor: size, currency: account.currency })}</span>
              <span aria-hidden="true" className="text-faint">
                ·
              </span>
            </>
          ) : null}
          <span>{markets}</span>
          <span aria-hidden="true" className="text-faint">
            ·
          </span>
          <span>{account.currency}</span>
        </p>

        {/* What kind of money this account holds, said once, near the identity. */}
        <p className="text-faint border-line mt-5 max-w-xl border-l-2 py-1 pl-4 text-body">
          {CAPITAL_KIND_MEANING[account.capitalKind]}
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          {/*
           * Only on a passed evaluation. The shortcut is the same Add Account flow with
           * this evaluation carried across — not a second way to create an account —
           * so there is one validation path, one Server Action and one lineage model.
           */}
          {canSeedFundedFrom(account) ? (
            <ButtonLink
              href={`/app/accounts/new?from=${account.id}`}
              variant="primary"
              size="md"
            >
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
              Create funded account
            </ButtonLink>
          ) : null}

          {/*
           * The same Add Trade flow the Trades workspace opens, with this account
           * carried across in the query string. Not a second entry form — the id is a
           * convenience, and the server re-resolves it under the authenticated uid.
           */}
          {account.status === "active" ? (
            <ButtonLink
              href={`/app/trades/new?account=${account.id}`}
              variant={canSeedFundedFrom(account) ? "secondary" : "primary"}
              size="md"
            >
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
              Add trade
            </ButtonLink>
          ) : null}
          <ButtonLink
            href={`/app/accounts/${account.id}/edit`}
            variant="secondary"
            size="md"
          >
            Edit account
          </ButtonLink>
        </div>

        {account.status === "archived" ? (
          <p className="text-faint mt-3.5 text-body">
            This account is archived, so no new trades can be recorded against it. Its
            existing history is unchanged. Restore it from Edit account to add more.
          </p>
        ) : null}
      </header>

      {/* ──────────────────────────────────────────────────────────── the panels ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-8">
          {/*
            * Counted by Firestore over every trade in this account, not by adding up the
            * page of them below — a total taken from whichever trades happened to be on
            * screen would be wrong in a way nobody could see.
            *
            * One account, one currency, never blended with an account holding a
            * different kind of money.
            */}
          <DashPanel icon={BarChart3} title="Performance" textSize="body">
            <div className="grid grid-cols-2 gap-x-6 gap-y-7 sm:grid-cols-3">
              {summary.startingBalance ? (
                <Stat
                  label="Starting balance"
                  value={formatCapital(summary.startingBalance)}
                  textSize="body"
                />
              ) : (
                <Stat label="Starting balance" value="Not set" textSize="body" />
              )}

              {/*
                * A balance, not a result — so it takes no gain or loss colour however
                * the account is doing. Absent rather than invented when the account
                * never recorded what it started with.
                */}
              <Stat
                label="Current balance"
                value={
                  summary.totalsStatus === "available" && summary.currentBalance
                    ? formatCapital(summary.currentBalance)
                    : "—"
                }
                textSize="body"
              />

              <Stat
                label="Net P&L"
                value={summary.netPnl ? formatPnl(summary.netPnl) : "—"}
                tone={
                  summary.netPnl && summary.netPnl.minor > 0
                    ? "gain"
                    : summary.netPnl && summary.netPnl.minor < 0
                      ? "loss"
                      : "plain"
                }
                textSize="body"
              />

              <Stat
                label="Trades"
                value={summary.trades === null ? "—" : String(summary.trades)}
                textSize="body"
              />

              <Stat
                label="Win rate"
                value={formatWinRate(summary.winRate)}
                textSize="body"
              />

              {/* Prop accounts that set a profit target, and only those. */}
              {summary.targetBalance ? (
                <Stat
                  label="Target balance"
                  value={formatCapital(summary.targetBalance)}
                  textSize="body"
                />
              ) : null}
            </div>

            {summary.totalsStatus === "unavailable" ? (
              <p className="text-faint mt-7 max-w-xl text-body">
                Performance is unavailable right now. Starting balance is shown exactly
                as recorded; no Trade totals or current balance have been assumed.
              </p>
            ) : null}

            {summary.totalsStatus === "available" && summary.startingBalance === null ? (
              <p className="text-faint mt-7 max-w-xl text-body">
                This account was recorded before Vertsai asked what it started with, so
                its balance cannot be worked out. Everything above that comes from trades
                is still counted.{" "}
                <Link
                  href={`/app/accounts/${account.id}/edit`}
                  className="text-muted hover:text-accent underline transition-colors duration-150"
                >
                  Set a starting balance
                </Link>
                .
              </p>
            ) : null}

            {summary.totalsStatus === "available" &&
            summary.startingBalance !== null &&
            summary.winRate.status === "no-trades" ? (
              <p className="text-faint mt-7 max-w-xl text-body">
                No trades yet, so the balance is what you started with.
              </p>
            ) : null}

            {summary.totalsStatus === "available" &&
            summary.winRate.status === "all-breakeven" ? (
              <p className="text-faint mt-7 max-w-xl text-body">
                No win rate yet because every recorded Trade is breakeven.
              </p>
            ) : null}

            {summary.totalsStatus === "available" &&
            summary.winRate.status === "unavailable" ? (
              <p className="text-faint mt-7 max-w-xl text-body">
                Win rate is unavailable right now. The balance, Net P&amp;L, and Trade
                count above are still calculated.
              </p>
            ) : null}
          </DashPanel>

          {/*
           * Firm rules sit beside performance rather than in the reference sidebar,
           * because that is what they are about — how this account is doing against the
           * firm's terms, not a static property of it.
           *
           * Progress uses only facts Vertsai has: canonical realised account P&L and a
           * complete published trading-day rollup. Daily firm-loss semantics still need
           * balance/equity history and remain explicitly unavailable. Evaluation and
           * Funded share this optional structure; Cash renders no firm-rules panel.
           */}
          {rulesPresentation ? (
            <DashPanel
              icon={Target}
              title={rulesPresentation.title}
              textSize="body"
              action={{ label: "Edit rules", href: `/app/accounts/${account.id}/edit` }}
            >
              {ruleRows.length > 0 ? (
                <>
                  <dl className="divide-line divide-y">
                    {ruleRows.map((row) => (
                      <div
                        key={row.term}
                        className="flex items-baseline justify-between gap-4 py-3 first:pt-0"
                      >
                        <dt className="text-faint shrink-0 text-body">{row.term}</dt>
                        <dd className="text-right text-body">
                          {row.value}
                          {/*
                            * Where the account stands, under the figure it is measured
                            * against — and where Vertsai cannot follow the rule, one
                            * quiet line saying so rather than a figure it guessed.
                            */}
                          {row.progress ? (
                            <span className="text-muted mt-0.5 block text-small">
                              {row.progress}
                            </span>
                          ) : null}
                          {row.pending ? (
                            <span className="text-faint mt-0.5 block text-small">
                              {row.pending}
                            </span>
                          ) : null}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {/*
                    * Offered only when it is the answer.
                    *
                    * Legacy history has no published rollup generation. The action
                    * recomputes it from source Trades before exposing the count.
                    */}
                  {needsDayRebuild ? (
                    <form action={rebuildAccountDaysAction} className="mt-5">
                      <input type="hidden" name="accountId" value={account.id} />
                      <p className="text-faint max-w-xl text-body">
                        Days traded have not been counted for trades recorded before
                        Vertsai kept them.{" "}
                        <button
                          type="submit"
                          className="text-muted hover:text-accent underline transition-colors duration-150"
                        >
                          Count them now
                        </button>
                        .
                      </p>
                    </form>
                  ) : null}

                  <p className="text-faint mt-5 max-w-xl text-body">
                    {rulesPresentation.configuredDescription}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[1.0625rem] leading-snug">No rules set yet.</p>
                  <p className="text-muted mt-2.5 max-w-prose text-body">
                    {rulesPresentation.emptyDescription}
                  </p>
                </>
              )}
            </DashPanel>
          ) : null}

          {/*
           * The newest few, rendered by the same component the Trades workspace uses.
           * Accounts owns no list logic of its own: no second query shape, no second row
           * definition, and nothing here that could disagree with the Trades screen.
           * Anything longer than a glance is a link to that screen, filtered.
           */}
          <DashPanel
            icon={LineChart}
            title="Recent trades"
            textSize="body"
            action={
              recent.trades.length > 0
                ? { label: "View all trades", href: `/app/trades?account=${account.id}` }
                : undefined
            }
          >
            {recent.trades.length === 0 ? (
              <>
                <p className="text-[1.0625rem] leading-snug">No trades yet.</p>
                <p className="text-muted mt-2.5 max-w-prose text-body">
                  Trades recorded against this account will appear here, newest first,
                  with execution quality kept separate from whether they made money.
                </p>
                {account.status === "active" ? (
                  <div className="mt-6">
                    <ButtonLink
                      href={`/app/trades/new?account=${account.id}`}
                      variant="secondary"
                      size="sm"
                    >
                      <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                      Add the first one
                    </ButtonLink>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="-mx-5 sm:-mx-6">
                  <TradeTable
                    trades={recent.trades}
                    accounts={new Map([[account.id, account]])}
                    showAccount={false}
                  />
                </div>
                {recent.nextCursor ? (
                  <p className="text-faint mt-5 text-body">
                    The newest {recent.trades.length}. The rest are on the Trades screen.
                  </p>
                ) : null}
              </>
            )}
          </DashPanel>
        </div>

        <div className="flex flex-col gap-4 lg:col-span-4">
          {source || derived.length > 0 || canSeedFundedFrom(account) ? (
            <DashPanel icon={GitBranch} title="Lineage" textSize="body">
              {source ? (
                <>
                  <SectionLabel tone="faint">Came from</SectionLabel>
                  <div className="mt-3">
                    <LineageLink account={source} />
                  </div>
                </>
              ) : null}

              {derived.length > 0 ? (
                <div className={source ? "mt-7" : undefined}>
                  <SectionLabel tone="faint">Led to</SectionLabel>
                  <div className="mt-3 space-y-2">
                    {derived.map((child) => (
                      <LineageLink key={child.id} account={child} />
                    ))}
                  </div>
                </div>
              ) : null}

              {canSeedFundedFrom(account) && derived.length === 0 ? (
                <p className="text-muted text-body">
                  This evaluation passed and has not led to a funded account yet.
                </p>
              ) : null}

              <p className="text-faint mt-6 text-body">
                Separate accounts with separate histories. Nothing was moved between
                them.
              </p>
            </DashPanel>
          ) : null}

          <DashPanel icon={CornerDownRight} title="Account details" textSize="body">
            <dl className="divide-line divide-y">
              {DETAILS.map((detail) => (
                <div
                  key={detail.term}
                  className="flex items-baseline justify-between gap-4 py-3 first:pt-0"
                >
                  <dt className="text-faint shrink-0 text-body">{detail.term}</dt>
                  <dd className="text-right text-body">{detail.value}</dd>
                </div>
              ))}
            </dl>

            <Link
              href={`/app/accounts/${account.id}/edit`}
              className="text-muted hover:text-accent group mt-6 inline-flex items-center gap-2 text-body transition-colors duration-150"
            >
              Edit account
              <ArrowRight
                className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </DashPanel>
        </div>
      </div>
    </div>
  );
}
