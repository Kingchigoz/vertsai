import Link from "next/link";
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, ArrowUpRight, ClipboardCheck, Landmark, Percent, Plus, Receipt, Scale, Target } from "lucide-react";

import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { CashFlowChart, CashFlowLegend, PersonalFlowChart, PersonalFlowLegend } from "@/components/app/finance/FinanceCharts";
import { FinanceMetric, FinancePanel, FinanceShell, PanelEmpty, PanelLink } from "@/components/app/finance/FinanceChrome";
import { ExcludedNotice, LedgerTable } from "@/components/app/finance/FinanceLedger";
import { Badge, BreakdownRows, Donut, Missing, ShareBar, colourSegments } from "@/components/app/finance/FinanceParts";
import { money, percent, signedMoney } from "@/components/app/finance/format";
import { ButtonLink } from "@/components/ui/Button";
import { hasFinanceRecords, readLinkedSourceEntries } from "@/lib/firestore/finance";
import { cn } from "@/lib/cn";
import { COST_CATEGORIES, FINANCE_CATEGORY_LABELS, categoriesFor, type CostCategory } from "@/lib/trading/finance";
import type { CapitalKind } from "@/lib/trading/accounts";
import {
  allocationState,
  allocationTotals,
  breakEven,
  cashFlowByMonth,
  checkBreakEvenSource,
  entriesInPeriod,
  evaluationSummary,
  linkedAcquisition,
  personalCashFlow,
  personalCashFlowByMonth,
  withdrawalSummary,
  payoutSummary,
  summarize,
  type BreakEven,
  type LinkedAcquisition,
  type PersonalCashFlow,
} from "@/lib/trading/finance-metrics";
import { formatFinanceDate, inPeriod, monthLabel } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, resolveFinanceContext, shellLinks, type FinanceContext } from "./finance-context";
import { overviewMode } from "./finance-tabs";

export const metadata = { title: "Finance" };

/**
 * Finance overview: one account's business, at a glance.
 *
 * Every figure is derived here from the account's own ledger through finance-metrics, the
 * one place each definition lives. Panels that have nothing honest to show say so and
 * point at what would fill them; none of them draws a zero it did not measure.
 */
export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance");

  if (!isFinanceContext(ctx)) {
    return <FinanceFirstRun theme={ctx.theme} createHref="/app/accounts/new" />;
  }

  const { account, accounts, period, today } = ctx;
  const data = await loadFinance(ctx);
  const currency = account.currency;
  const accountSelect = <CalendarAccountSelect accounts={accounts} account={account} href={(next) => ctx.href("overview", { account: next.account })} />;

  const accountHasRecords = data.entries.length > 0 || data.evaluations.length > 0 || data.excludedCount > 0;
  const mode = overviewMode({
    accountHasRecords,
    anyAccountHasRecords: accountHasRecords || (await hasFinanceRecords(ctx.uid, accounts.filter((a) => a.id !== account.id).map((a) => a.id))),
  });
  const first = firstAction(ctx);
  const header = HEADER[account.capitalKind];

  /* The illustrated first-run only for a trader who has not started Finance on any account. */
  if (mode === "first-run") {
    return <FinanceFirstRun theme={ctx.theme} createHref={first.href} accountSelect={accountSelect} />;
  }

  /* An account with nothing yet stays in the workspace, with its own first action. */
  if (mode === "empty-account") {
    return (
      <FinanceShell theme={ctx.theme} title={header.title} description={header.description} accounts={accounts} account={account} period={period} {...shellLinks(ctx, "overview")}>
        <AccountEmpty ctx={ctx} first={first} />
      </FinanceShell>
    );
  }

  const periodEntries = entriesInPeriod(data.entries, period);
  const summary = summarize(periodEntries);
  const flow = cashFlowByMonth(periodEntries, period, today).map((m) => ({
    ...m,
    label: monthLabel(m.month),
    longLabel: `${monthLabel(m.month, "long")} ${m.month.slice(0, 4)}`,
  }));

  const funded = account.capitalKind === "funded";
  const evaluation = account.capitalKind === "evaluation";
  const personal = account.capitalKind === "cash";
  /* A personal account's own figures: its capital moving, never Money In / Money Out. */
  const cash = personal ? personalCashFlow(periodEntries) : null;
  const evaluations = evaluation ? evaluationSummary(
    data.evaluations.filter((e) => inPeriod(e.startedOn, period)),
    periodEntries,
    accounts.filter((a) => a.sourceAccountId === account.id && a.capitalKind === "funded").length,
  ) : null;
  let linked: LinkedAcquisition = { state: "none" };
  if (funded) {
    const source = checkBreakEvenSource(account, accounts);
    if (source.ok) linked = linkedAcquisition(account, source.source, await readLinkedSourceEntries(ctx.uid, source.source), accounts);
    else if (source.state === "excluded") linked = source;
  }
  const even = funded ? breakEven(data.entries, linked) : null;

  const allocation = allocationState(data.entries, data.allocations);
  const allocatedInPeriod = allocation.allocated.filter((a) => inPeriod(a.payout.occurredOn, period));

  const netTone = summary.netMinor > 0 ? "gain" : summary.netMinor < 0 ? "loss" : "plain";
  const personalFlow = personal
    ? personalCashFlowByMonth(periodEntries, period, today).map((m) => ({
        ...m,
        label: monthLabel(m.month),
        longLabel: `${monthLabel(m.month, "long")} ${m.month.slice(0, 4)}`,
      }))
    : [];

  return (
    <FinanceShell
      theme={ctx.theme}
      title={header.title}
      description={header.description}
      accounts={accounts}
      account={account}
      period={period}
      {...shellLinks(ctx, "overview")}
    >
      {data.excludedCount > 0 ? <ExcludedNotice count={data.excludedCount} currency={currency} /> : null}

      {/* The figures each kind of account is about; none that would only read "not applicable". */}
      {cash ? <PersonalFigures cash={cash} currency={currency} period={period.label} /> : (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <FinanceMetric icon={ArrowUpRight} label="Total spent" value={money(summary.spentMinor, currency)} detail={`${countOf(periodEntries.filter((e) => e.direction === "out").length, "cost")} in ${period.label.toLowerCase()}`} />
        {funded ? (
          <FinanceMetric
            icon={Landmark}
            label="Total payouts"
            value={money(summary.payoutsMinor, currency)}
            detail={summary.pendingPayoutCount > 0 ? `${money(summary.pendingPayoutsMinor, currency)} pending, not counted` : "Received payouts, your share"}
          />
        ) : evaluations ? (
          <FinanceMetric
            icon={ClipboardCheck}
            label="Attempts"
            value={String(evaluations.attempts)}
            detail={`${evaluations.passed} passed, ${evaluations.failed} failed, ${evaluations.active} active`}
          />
        ) : null}
        <FinanceMetric icon={Scale} label="Net result" value={signedMoney(summary.netMinor, currency)} tone={netTone} detail="Money in minus money out" />
        {funded ? (
          <FinanceMetric
            icon={Percent}
            label="ROI"
            value={summary.roi === null ? "Unavailable" : percent(summary.roi, { signed: true })}
            tone={summary.roi === null ? "unavailable" : summary.roi > 0 ? "gain" : summary.roi < 0 ? "loss" : "plain"}
            detail={summary.roi === null ? "Nothing spent in this period" : "Net result ÷ total spent"}
          />
        ) : evaluations ? (
          <FinanceMetric
            icon={Target}
            label="Pass rate"
            value={evaluations.passRate === null ? "Not decided yet" : percent(evaluations.passRate)}
            tone={evaluations.passRate === null ? "unavailable" : "plain"}
            detail="Of passed and failed attempts"
          />
        ) : null}
      </div>
      )}

      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)_minmax(0,1fr)]">
        {cash ? (
          <>
            <FinancePanel title="Cash flow" className="md:col-span-2 xl:col-span-1" action={<PersonalFlowLegend credits={cash.creditsMinor > 0} className="hidden justify-end sm:flex" />}>
              {personalFlow.some((m) => m.depositedMinor + m.withdrawnMinor + m.expensesMinor + m.creditsMinor > 0) ? (
                <PersonalFlowChart data={personalFlow} currency={currency} label={`Cash flow, ${period.label.toLowerCase()}`} height={150} heightClassName={CHART_HEIGHT} showLegend={false} />
              ) : (
                <PanelEmpty title="No money moved in this period" body="Choose a longer period, or record a deposit, a withdrawal or an expense." />
              )}
            </FinancePanel>
            <WithdrawalsPanel ctx={ctx} periodEntries={periodEntries} currency={currency} />
            <ExpensesPanel cash={cash} currency={currency} />
          </>
        ) : (
          <>
        <FinancePanel title="Net cash flow" className="md:col-span-2 xl:col-span-1" action={<CashFlowLegend className="hidden sm:flex" />}>
          {flow.some((m) => m.inMinor !== 0 || m.outMinor !== 0) ? (
            <CashFlowChart data={flow} currency={currency} label={`Net cash flow, ${period.label.toLowerCase()}`} height={150} heightClassName={CHART_HEIGHT} showLegend={false} />
          ) : (
            <PanelEmpty title="No money moved in this period" body="Choose a longer period, or record a cost or payout." />
          )}
        </FinancePanel>

        <MoneyInPanel summary={summary} currency={currency} payouts={funded} />
        <MoneyOutPanel summary={summary} currency={currency} />
          </>
        )}
      </div>

      {/* The lower row is the account's own: payouts and break-even on a funded account, its challenges on an evaluation. */}
      <div
        className={cn(
          "mt-3 grid gap-3",
          funded ? "md:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,0.9fr)]" : "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]",
        )}
      >
        <FinancePanel title="Recent transactions" action={<PanelLink href={ctx.href("transactions")}>View all</PanelLink>}>
          {periodEntries.length > 0 ? (
            <LedgerTable entries={periodEntries.slice(0, 8)} visibleRows={5} currency={currency} caption="Most recent transactions in this period" />
          ) : (
            <PanelEmpty title="Nothing recorded in this period" />
          )}
        </FinancePanel>

        {evaluation ? <EvaluationPanel ctx={ctx} data={data} periodEntries={periodEntries} /> : null}

        {personal ? (
          <FinancePanel title="Withdrawal allocation" action={<PanelLink href={ctx.href("allocation")}>View all</PanelLink>}>
            <AllocationSummary allocated={allocatedInPeriod} unallocatedCount={allocation.unallocated.length} currency={currency} allocateHref={ctx.href("allocation")} noun="withdrawal" />
          </FinancePanel>
        ) : null}

        {funded ? (
          <>
            <PayoutPanel ctx={ctx} periodEntries={periodEntries} currency={currency} />
            <FinancePanel title="Payout allocation" action={<PanelLink href={ctx.href("allocation")}>View all</PanelLink>}>
              <AllocationSummary allocated={allocatedInPeriod} unallocatedCount={allocation.unallocated.length} currency={currency} allocateHref={ctx.href("allocation")} noun="payout" />
            </FinancePanel>
            <FinancePanel title="Account break-even">{even ? <BreakEvenSummary even={even} currency={currency} /> : null}</FinancePanel>
          </>
        ) : null}
      </div>
    </FinanceShell>
  );
}

/* ────────────────────────────────────────────── by kind of account ───── */

/** The cash-flow chart fills the space a tall, wide screen gives it, and is 150px elsewhere. */
const CHART_HEIGHT = "h-[150px] xl:h-[clamp(150px,calc(100dvh-760px),clamp(300px,calc(100vw-1500px),460px))]";

/** What the Overview is about, in the account's own terms. */
const HEADER: Record<CapitalKind, { title: string; description: string }> = {
  funded: { title: "Your trading finances", description: "What this account costs, what it pays out, and the business behind your trading." },
  evaluation: { title: "Your trading finances", description: "What this challenge costs, and how each attempt ends." },
  cash: { title: "Your trading finances", description: "The money you put into this account, what you take out of it, and what trading on it costs." },
};

/** The first thing to record on an account with nothing yet, and a second way in where there is one. */
function firstAction(ctx: FinanceContext): { label: string; href: string; secondary: { label: string; href: string } | null } {
  /* from=overview: cancelling the dialog these open comes back here, not to the tab it opened on. */
  const add = (tab: Parameters<FinanceContext["href"]>[0], what: string) => ctx.href(tab, { extra: { add: what, from: "overview" } });
  const cost = { label: "Record a cost", href: add("transactions", "transaction") };
  switch (ctx.account.capitalKind) {
    case "evaluation":
      return { label: "Add evaluation", href: add("evaluations", "evaluation"), secondary: cost };
    case "funded":
      return { label: "Add payout", href: add("payouts", "payout"), secondary: cost };
    case "cash":
      /* A personal account usually starts with the money put into it. */
      return { label: "Add deposit", href: add("transactions", "deposit"), secondary: { label: "Add withdrawal", href: add("withdrawals", "withdrawal") } };
  }
}

const EMPTY_BODY: Record<CapitalKind, string> = {
  evaluation:
    "Add the evaluation you bought: its fee, when it started and how it ends. The resets, activation and other costs of this challenge are recorded alongside it.",
  funded:
    "Record each payout when the firm pays you, and the activation, reset and tool costs this account carries. Finance then shows what it has really earned you.",
  cash: "Record the capital you deposit into this account and the money you withdraw from it, then decide where each withdrawal goes. Platform, data and tool expenses are recorded here too.",
};

/**
 * An account with no Finance records, inside the normal workspace. Not the illustrated
 * first-run: the trader is already using Finance, and this account simply has nothing yet.
 * It says what is recorded here — this kind of account's own categories — and offers the
 * one first action that fits it.
 */
function AccountEmpty({ ctx, first }: { ctx: FinanceContext; first: ReturnType<typeof firstAction> }) {
  const tracked = categoriesFor(ctx.account.capitalKind).map((c) => FINANCE_CATEGORY_LABELS[c]);
  return (
    <section
      aria-labelledby="account-empty-title"
      className="bg-surface border-line grid gap-6 rounded-2xl border px-5 py-6 sm:px-7 sm:py-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-10"
    >
      <div className="min-w-0">
        <h2 id="account-empty-title" className="text-text text-[1.25rem] leading-snug font-semibold tracking-[-0.015em] text-balance">
          Nothing recorded on {ctx.account.name} yet
        </h2>
        <p className="text-muted mt-2 max-w-[60ch] text-[0.9375rem] leading-relaxed">{EMPTY_BODY[ctx.account.capitalKind]}</p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
          <ButtonLink href={first.href} variant="primary" size="md" className="max-sm:h-11">
            <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
            {first.label}
          </ButtonLink>
          {first.secondary ? (
            <Link
              href={first.secondary.href}
              className="text-muted hover:text-text focus-visible:outline-accent rounded text-small font-medium underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-2 max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
            >
              {first.secondary.label}
            </Link>
          ) : null}
        </div>
      </div>
      <div className="border-line min-w-0 max-lg:border-t max-lg:pt-5 lg:border-l lg:pl-10">
        <h3 className="text-text text-small font-medium">Recorded on this account</h3>
        <ul className="text-muted mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[0.875rem]">
          {tracked.map((label) => (
            <li key={label} className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="bg-line-strong size-1.5 shrink-0 rounded-full" />
              <span className="truncate" title={label}>{label}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ─────────────────────────────────────────────── personal account ───── */

/**
 * A personal account's four figures, read left to right as the sum they make: what went in,
 * what came back out, what was spent, and the net of the three. Net cash flow is cash
 * movement, not trading P&L, and is never coloured as a gain or a loss: a trader who has
 * funded an account is negative by design, and that is not a loss.
 */
function PersonalFigures({ cash, currency, period }: { cash: PersonalCashFlow; currency: string; period: string }) {
  const credits = cash.creditsMinor > 0;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <FinanceMetric icon={ArrowUpFromLine} label="Deposited" value={money(cash.depositedMinor, currency)} detail={`${countOf(cash.depositCount, "deposit")} in ${period.toLowerCase()}`} />
      <FinanceMetric
        icon={ArrowDownToLine}
        label="Withdrawn"
        value={money(cash.withdrawnMinor, currency)}
        detail={cash.pendingWithdrawalCount > 0 ? `${money(cash.pendingWithdrawalMinor, currency)} pending, not counted` : `${countOf(cash.withdrawalCount, "completed withdrawal")} in ${period.toLowerCase()}`}
      />
      <FinanceMetric icon={Receipt} label="Expenses" value={money(cash.expensesMinor, currency)} detail={`${countOf(cash.expenseCount, "expense")} in ${period.toLowerCase()}`} />
      <FinanceMetric
        icon={Scale}
        label="Net cash flow"
        value={signedMoney(cash.netMinor, currency)}
        detail={credits ? "Withdrawn and credits, less deposits and expenses. Not trading P&L." : "Withdrawn, less deposits and expenses. Not trading P&L."}
      />
    </div>
  );
}

function WithdrawalsPanel({ ctx, periodEntries, currency }: { ctx: FinanceContext; periodEntries: ReturnType<typeof entriesInPeriod>; currency: string }) {
  const w = withdrawalSummary(periodEntries);
  return (
    <FinancePanel title="Withdrawals" action={<PanelLink href={ctx.href("withdrawals")}>View all</PanelLink>}>
      {w.completedCount === 0 && w.pendingCount === 0 && w.cancelledCount === 0 ? (
        <PanelEmpty title="No withdrawals in this period" body="Money you move out of this account to your bank appears here." />
      ) : (
        <dl className="flex flex-col gap-1.5">
          <Line label="Completed" value={w.completedCount} />
          <Line label="Withdrawn" value={money(w.totalMinor, currency)} strong />
          <Line label="Last withdrawal" value={w.latest ? formatFinanceDate(w.latest.occurredOn, "long") : <Missing reason="None completed" />} />
          <div className="border-line my-1 border-t" />
          <Line label="Pending" value={w.pendingCount === 0 ? "None" : `${money(w.pendingMinor, currency)} (${w.pendingCount})`} />
          <Line label="Cancelled" value={w.cancelledCount} />
        </dl>
      )}
    </FinancePanel>
  );
}

/** What was spent, by category. Refunds and other income are shown apart, never netted in. */
function ExpensesPanel({ cash, currency }: { cash: PersonalCashFlow; currency: string }) {
  const segments = colourSegments(
    COST_CATEGORIES.map((c: CostCategory) => ({ key: c, label: FINANCE_CATEGORY_LABELS[c], amountMinor: cash.expensesByCategory[c] }))
      .filter((s) => s.amountMinor > 0)
      .sort((a, b) => b.amountMinor - a.amountMinor),
  );
  const credits = cash.creditsMinor > 0 ? (
    <p className="text-faint text-[0.75rem] leading-relaxed">
      {money(cash.creditsMinor, currency)} in refunds and other income is counted in net cash flow, not here.
    </p>
  ) : null;
  return (
    <FinancePanel title="Expenses" action={<span className="text-text text-[1rem] font-semibold tabular-nums">{money(cash.expensesMinor, currency)}</span>}>
      {segments.length > 0 ? (
        <div className="flex flex-1 flex-col justify-between gap-4">
          <BreakdownRows rows={segments} currency={currency} total={cash.expensesMinor} />
          <div className="flex flex-col gap-3">
            <ShareBar parts={segments} label="Share of expenses by category" />
            {credits}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          <PanelEmpty title="No expenses in this period" body="Platform, data and tool costs appear here. Deposits are never expenses." />
          {credits}
        </div>
      )}
    </FinancePanel>
  );
}

type Summary = ReturnType<typeof summarize>;

function MoneyInPanel({ summary, currency, payouts }: { summary: Summary; currency: string; payouts: boolean }) {
  /* Payouts are a row only where payouts can arrive. */
  const rows = [
    ...(payouts ? [{ key: "payout", label: "Payouts", amountMinor: summary.payoutsMinor, color: "var(--fin-1)" }] : []),
    { key: "refund", label: "Refunds", amountMinor: summary.refundsMinor, color: "var(--fin-4)" },
    { key: "other_income", label: "Other income", amountMinor: summary.otherIncomeMinor, color: "var(--fin-2)" },
  ];
  return (
    <FinancePanel title="Money in" action={<span className="text-text text-[1rem] font-semibold tabular-nums">{money(summary.moneyInMinor, currency)}</span>}>
      {summary.moneyInMinor > 0 ? (
        <div className="flex flex-1 flex-col justify-between gap-4">
          <BreakdownRows rows={rows} currency={currency} total={summary.moneyInMinor} />
          <ShareBar parts={rows} label="Share of money in by type" />
        </div>
      ) : (
        <PanelEmpty title="Nothing received in this period" body={summary.pendingPayoutCount > 0 ? `${money(summary.pendingPayoutsMinor, currency)} in pending payouts is not counted until received.` : undefined} />
      )}
    </FinancePanel>
  );
}

function MoneyOutPanel({ summary, currency }: { summary: Summary; currency: string }) {
  const segments = colourSegments(
    COST_CATEGORIES.map((c) => ({ key: c, label: FINANCE_CATEGORY_LABELS[c], amountMinor: summary.spentByCategory[c] }))
      .filter((s) => s.amountMinor > 0)
      .sort((a, b) => b.amountMinor - a.amountMinor),
  );
  return (
    <FinancePanel title="Money out" action={<span className="text-text text-[1rem] font-semibold tabular-nums">{money(summary.spentMinor, currency)}</span>}>
      {segments.length > 0 ? (
        <div className="flex flex-1 flex-col justify-between gap-4">
          <BreakdownRows rows={segments} currency={currency} total={summary.spentMinor} />
          <ShareBar parts={segments} label="Share of money out by category" />
        </div>
      ) : (
        <PanelEmpty title="No costs in this period" />
      )}
    </FinancePanel>
  );
}

function Line({ label, value, strong = false }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
      <dt className="text-muted">{label}</dt>
      <dd className={strong ? "text-text font-medium tabular-nums" : "text-text tabular-nums"}>{value}</dd>
    </div>
  );
}

function EvaluationPanel({
  ctx,
  data,
  periodEntries,
}: {
  ctx: Parameters<typeof shellLinks>[0];
  data: Awaited<ReturnType<typeof loadFinance>>;
  periodEntries: ReturnType<typeof entriesInPeriod>;
}) {
  const inPeriodEvaluations = data.evaluations.filter((e) => inPeriod(e.startedOn, ctx.period));
  const fundedCount = ctx.accounts.filter((a) => a.sourceAccountId === ctx.account.id && a.capitalKind === "funded").length;
  const s = evaluationSummary(inPeriodEvaluations, periodEntries, fundedCount);
  const currency = ctx.account.currency;
  return (
    <FinancePanel title="Evaluations" action={<PanelLink href={ctx.href("evaluations")}>View all</PanelLink>}>
      {s.attempts === 0 && s.costMinor === 0 ? (
        <PanelEmpty title="No evaluations in this period" />
      ) : (
        <dl className="flex flex-col gap-1.5">
          <Line label="Attempts" value={s.attempts} />
          <Line label="Passed" value={s.passed} />
          <Line label="Failed" value={s.failed} />
          <Line label="Pass rate" value={s.passRate === null ? "Not decided yet" : percent(s.passRate)} strong />
          <div className="border-line my-1 border-t" />
          <Line label="Evaluation costs" value={money(s.costMinor, currency)} />
          <Line label="Average per attempt" value={s.averagePerAttemptMinor === null ? <Missing reason="No attempts" /> : money(s.averagePerAttemptMinor, currency)} />
          <Line label="Funded accounts linked" value={s.fundedCount} />
          <Line label="Cost per funded account" value={s.averagePerFundedMinor === null ? "None linked yet" : money(s.averagePerFundedMinor, currency)} />
        </dl>
      )}
    </FinancePanel>
  );
}

function PayoutPanel({ ctx, periodEntries, currency }: { ctx: Parameters<typeof shellLinks>[0]; periodEntries: ReturnType<typeof entriesInPeriod>; currency: string }) {
  const p = payoutSummary(periodEntries);
  return (
    <FinancePanel title="Payouts" action={<PanelLink href={ctx.href("payouts")}>View all</PanelLink>}>
      {p.receivedCount === 0 && p.pendingCount === 0 ? (
        <PanelEmpty title="No payouts in this period" />
      ) : (
        <dl className="flex flex-col gap-1.5">
          <Line label="Received" value={p.receivedCount} />
          <Line label="Total received" value={money(p.totalMinor, currency)} strong />
          <Line label="Average payout" value={p.averageMinor === null ? <Missing reason="No payouts received" /> : money(p.averageMinor, currency)} />
          <Line label="Largest payout" value={p.largest ? money(p.largest.amountMinor, currency) : <Missing reason="No payouts received" />} />
          <div className="border-line my-1 border-t" />
          <Line label="Pending" value={p.pendingCount === 0 ? "None" : `${money(p.pendingMinor, currency)} (${p.pendingCount})`} />
          <Line label="Rejected" value={p.rejectedCount} />
        </dl>
      )}
    </FinancePanel>
  );
}

function AllocationSummary({
  allocated,
  unallocatedCount,
  currency,
  allocateHref,
  noun,
}: {
  allocated: ReturnType<typeof allocationState>["allocated"];
  unallocatedCount: number;
  currency: string;
  allocateHref: string;
  noun: "payout" | "withdrawal";
}) {
  const totals = allocationTotals(allocated);
  const segments = colourSegments(totals.categories);
  return (
    <div className="flex flex-1 flex-col gap-3">
      {unallocatedCount > 0 ? (
        <Link href={allocateHref} className="border-caution/40 bg-caution/10 text-text hover:bg-caution/15 focus-visible:outline-accent flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[0.8125rem] transition-colors focus-visible:outline-2">
          <span>{unallocatedCount} {noun}{unallocatedCount === 1 ? "" : "s"} to allocate</span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}
      {totals.totalMinor > 0 ? (
        <div className="flex items-center gap-4">
          <Donut segments={segments} size={92} thickness={10} centre={money(totals.totalMinor, currency)} caption="Allocated" label={`Allocated ${noun}s by category`} />
          <div className="min-w-0 flex-1">
            <ul className="flex flex-col gap-1.5">
              {segments.map((s) => (
                <li key={s.key} className="flex items-center gap-1.5 text-[0.75rem]">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                  <span className="text-muted min-w-0 flex-1 leading-snug">{s.label}</span>
                  <span className="text-faint tabular-nums">{percent(s.amountMinor / totals.totalMinor, { digits: 0 })}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : unallocatedCount === 0 ? (
        <PanelEmpty
          title={`No allocated ${noun}s in this period`}
          body={noun === "withdrawal" ? "Completed withdrawals appear in Allocation, ready to be split." : "Received payouts appear in Allocation, ready to be split."}
        />
      ) : null}
    </div>
  );
}

function BreakEvenSummary({ even, currency }: { even: BreakEven; currency: string }) {
  const done = even.progress !== null && even.remainingMinor === 0;
  return (
    <div className="flex flex-1 flex-col gap-3">
      {even.progress === null ? (
        <PanelEmpty title="Nothing invested yet" body="Record this account's costs to measure break-even." />
      ) : (
        <>
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <p className="text-text text-[1.25rem] font-semibold tabular-nums">
                {done ? signedMoney(even.surplusMinor, currency) : money(even.remainingMinor, currency)}
              </p>
              <Badge tone={done ? "accent" : "muted"}>{done ? "Broken even" : `${percent(even.progress, { digits: 0 })} recovered`}</Badge>
            </div>
            <p className="text-faint text-[0.75rem]">{done ? "Beyond break-even, all time" : "Still to recover, all time"}</p>
          </div>
          <div aria-hidden="true" className="bg-surface-raised h-1.5 overflow-hidden rounded-full">
            <div className="bg-accent-deep h-full rounded-full [[data-theme=dark]_&]:bg-accent" style={{ width: `${Math.round(even.progress * 100)}%` }} />
          </div>
          <dl className="flex flex-col gap-1.5">
            <Line label="Own costs" value={money(even.ownSpentMinor, currency)} />
            {even.linked.state === "included" ? <Line label="Linked evaluation costs" value={money(even.linked.acquisitionMinor, currency)} /> : null}
            <Line label="Recovered" value={money(even.recoveredMinor, currency)} />
          </dl>
          <LinkedNote linked={even.linked} />
        </>
      )}
    </div>
  );
}

/** Says where the attributed cost came from, and that it is not a second expense. */
function LinkedNote({ linked }: { linked: LinkedAcquisition }) {
  if (linked.state === "none") return null;
  if (linked.state === "excluded") {
    return <p className="text-faint text-[0.75rem] leading-relaxed">Linked evaluation {linked.sourceName} is not included. {linked.reason}</p>;
  }
  return (
    <p className="text-faint text-[0.75rem] leading-relaxed">
      Includes the acquisition cost of {linked.sourceName}, the evaluation this account came from. It is attributed here, not spent again
      {linked.sharedWith.length > 0 ? `, and is also attributed to ${linked.sharedWith.join(", ")}` : ""}.
    </p>
  );
}

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
