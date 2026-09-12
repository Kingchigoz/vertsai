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
import { DashPanel, StatSlot } from "@/components/app/DashPanel";
import { TradeTable } from "@/components/app/TradeTable";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { listTradePage } from "@/lib/firestore/trades";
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
import { formatCapital, formatMoney } from "@/lib/trading/money";
import { DRAWDOWN_LABELS } from "@/lib/trading/evaluation-rules";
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
 * Trades workspace uses, so this page cannot drift from that one. Performance is still
 * empty on purpose: account-level summaries belong to running totals, and adding up
 * whichever trades fit in a panel would produce a figure that looks authoritative and
 * is wrong the moment a trader has more than five.
 *
 * ─── On the financial rule ─────────────────────────────────────────────────────────
 *
 * A single account has exactly one capitalKind, so when performance lands it can
 * legitimately show one figure — and the page states which kind of money that is, so
 * "Net P&L" on an evaluation is never mistaken for earnings. Cross-account views keep
 * using the segmented FinancialTotals type, which has no combined member.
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
   * One short page, through the same cursor-paged reader the Trades screen uses. The
   * cursor it returns is read only to know whether there are more — this panel never
   * pages, it links.
   */
  const recent = await listTradePage(user.uid, { accountId: account.id, limit: 5 });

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

  /*
   * Rules are configuration, not progress. Nothing here is measured against trades, so
   * the panel states the targets and says plainly that tracking arrives later, rather
   * than implying a calculation that has not been made.
   */
  const ruleRows: { term: string; value: string }[] = [];
  if (account.rules) {
    const amount = (term: string, minor: number | null) => {
      if (minor == null) return;
      ruleRows.push({
        term,
        value: formatMoney({ minor, currency: account.currency }),
      });
    };

    amount("Profit target", account.rules.profitTargetMinor);
    amount("Maximum loss", account.rules.maxLossMinor);
    amount("Daily loss limit", account.rules.dailyLossLimitMinor);

    if (account.rules.minTradingDays != null) {
      ruleRows.push({
        term: "Minimum trading days",
        value: String(account.rules.minTradingDays),
      });
    }
    if (account.rules.drawdownType) {
      ruleRows.push({
        term: "Drawdown",
        value: DRAWDOWN_LABELS[account.rules.drawdownType],
      });
    }
  }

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
          <DashPanel icon={BarChart3} title="Performance" textSize="body">
            <div className="grid grid-cols-3 gap-x-6 gap-y-7">
              <StatSlot label="Net P&L" textSize="body" />
              <StatSlot label="Win rate" textSize="body" />
              <StatSlot label="Trades" textSize="body" />
            </div>
            <p className="text-faint mt-7 max-w-xl text-body">
              Not calculated yet. These are account-level summaries, which Vertsai will
              compute once it keeps running totals rather than by adding up a page of
              trades — a figure derived from whichever trades happened to be on screen
              would be wrong in a way nobody could see. When they arrive they describe
              this account alone, never blended with accounts holding a different kind
              of money.
            </p>
          </DashPanel>

          {/*
           * Evaluation progress sits beside performance rather than in the reference
           * sidebar, because that is what it is about — how this account is doing
           * against the firm's terms, not a static property of it.
           *
           * Today it shows the configured rules and nothing else. No figure is derived,
           * because deriving one needs trades: a "$0 / $3,000" or "0 / 5 days" would be
           * a calculation presented as fact when nothing has been calculated. When
           * trades and rollups exist this same card grows realised P&L against the
           * target, remaining loss room and completed trading days — against these same
           * numbers, in this same place.
           *
           * Evaluation accounts only. A funded account runs under different terms and a
           * cash account under none, so neither renders this at all.
           */}
          {account.capitalKind === "evaluation" ? (
            <DashPanel
              icon={Target}
              title="Evaluation progress"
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
                        <dd className="text-right text-body">{row.value}</dd>
                      </div>
                    ))}
                  </dl>

                  <p className="text-faint mt-5 max-w-xl text-body">
                    Progress against these is not calculated yet — it needs the same
                    running totals Performance is waiting on. Vertsai will flag a target
                    that looks reached or a limit that looks breached; you confirm the
                    outcome with your firm either way.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[1.0625rem] leading-snug">No rules set yet.</p>
                  <p className="text-muted mt-2.5 max-w-prose text-body">
                    Add your firm&apos;s profit target and limits under Advanced settings
                    and they will appear here. Vertsai will flag a target that looks
                    reached or a limit that looks breached — you confirm the outcome with
                    your firm.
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
