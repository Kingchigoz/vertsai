import { AccountEmpty } from "@/components/app/finance/AccountEmpty";
import { FinanceHeader } from "@/components/app/finance/FinanceHeader";
import { RememberAccountRecords } from "@/components/app/finance/FinanceLoadingShape";
import { FinanceShellExpected } from "@/components/app/finance/FinanceWorkspace";
import { colourSegments } from "@/components/app/finance/FinanceParts";
import {
  AllocationGlance,
  AttemptChain,
  Categories,
  Figure,
  MonthChart,
  Panel,
  Rows,
  TextLink,
  money,
  plural,
  signed,
  type LedgerRow,
} from "@/components/app/finance/OverviewParts";
import { listAccountsLinkedTo } from "@/lib/firestore/accounts";
import { financeStartedElsewhere } from "@/lib/firestore/request-reads";
import { COST_CATEGORIES, FINANCE_CATEGORY_LABELS, type FinanceEntry } from "@/lib/trading/finance";
import {
  allocationState,
  allocationTotals,
  cashFlowByMonth,
  entriesInPeriod,
  evaluationCostMinor,
  personalCashFlow,
  personalCashFlowByMonth,
  summarize,
} from "@/lib/trading/finance-metrics";
import { inPeriod, monthLabel } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, resolveFinanceContext, type FinanceContext } from "../finance-context";
import { financeHeaderView } from "../finance-standing";
import { firstAction, overviewMode } from "../finance-tabs";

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

  /* No accounts: the workspace draws the first-run that sends the trader to create one. */
  if (!isFinanceContext(ctx)) return null;

  const { account, period, today } = ctx;
  const data = await loadFinance(ctx);
  const currency = account.currency;

  const accountHasRecords = data.entries.length > 0 || data.evaluations.length > 0 || data.excludedCount > 0;
  /*
   * Only an account with nothing on it needs to know about the others; a populated one never
   * asks. When Finance has just been entered, the layout has already answered this in the same
   * request and the answer is reused (financeStartedElsewhere).
   */
  const mode = overviewMode({
    accountHasRecords,
    anyAccountHasRecords: accountHasRecords || (await financeStartedElsewhere(ctx.uid, account.id)),
  });
  /* Lets the next Overview skeleton for this account draw what is really on it (ids and true/false only). */
  const remember = <RememberAccountRecords accountId={account.id} hasRecords={accountHasRecords} />;

  /*
   * The illustrated first-run, for a trader who has not started Finance on any account, is
   * drawn by the workspace around this page; this only confirms that is what it should be.
   */
  if (mode === "first-run") return <FinanceShellExpected shown={false} />;

  /* An account with nothing yet stays in the workspace, with its own first action. */
  if (mode === "empty-account") {
    return (
      <>
        <FinanceShellExpected shown />
        {remember}
        <FinanceHeader view={await financeHeaderView(ctx, data, "overview")} />
        <div className="mt-6" />
        <AccountEmpty
          accountName={account.name}
          kind={account.capitalKind}
          first={firstAction(account.capitalKind, (tab, extra) => ctx.href(tab, { extra }))}
        />
      </>
    );
  }

  const periodEntries = [...entriesInPeriod(data.entries, period)].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
  const header = await financeHeaderView(ctx, data, "overview");
  const allocation = allocationState(data.entries, data.allocations);
  const allocatedIds = new Set(allocation.allocated.map((a) => a.payout.id));
  const rowOf = (entry: FinanceEntry, personal: boolean) => ledgerRow(ctx, entry, personal, allocatedIds);
  const summary = summarize(periodEntries);
  const costs = periodEntries.filter((e) => e.direction === "out");
  const categories = COST_CATEGORIES.map((c) => ({ key: c, label: FINANCE_CATEGORY_LABELS[c], amountMinor: summary.spentByCategory[c] }))
    .filter((r) => r.amountMinor > 0)
    .sort((a, b) => b.amountMinor - a.amountMinor);
  const allTransactions = <TextLink href={ctx.href("transactions")}>All transactions</TextLink>;

  /* ── an evaluation: its attempts, where the money went, the latest records ── */
  if (account.capitalKind === "evaluation") {
    const attempts = [...data.evaluations].sort((a, b) => a.startedOn.localeCompare(b.startedOn) || a.createdAt.localeCompare(b.createdAt));
    const became = (await listAccountsLinkedTo(ctx.uid, account.id)).find((a) => a.capitalKind === "funded")?.name ?? null;
    return (
      <>
        <FinanceShellExpected shown />
        {remember}
        <FinanceHeader view={header} />
        <div className="mt-5 grid gap-4 xl:grid-cols-12 xl:gap-5">
          <Panel title="The attempts" className="xl:col-span-8" action={<TextLink href={ctx.href("evaluations")}>All attempts</TextLink>}>
            <AttemptChain
              currency={currency}
              became={became}
              attempts={attempts.map((e, i) => ({
                id: e.id,
                n: i + 1,
                status: e.status,
                costMinor: evaluationCostMinor(e.id, data.entries),
                from: e.startedOn,
                to: e.endedOn,
                href: ctx.href("evaluations", { extra: { edit: e.id } }),
              }))}
            />
          </Panel>
          <Panel title="Where it went" className="xl:col-span-4">
            <Categories rows={categories} totalMinor={summary.spentMinor} count={costs.length} currency={currency} empty="No costs in this period." />
          </Panel>
          <Panel title="Latest" className="xl:col-span-8" action={allTransactions}>
            <Rows rows={periodEntries.slice(0, 5).map((e) => rowOf(e, false))} empty="Nothing recorded in this period." />
          </Panel>
          <Panel title="Payouts" className="xl:col-span-4">
            <p className="text-muted text-[0.875rem] leading-relaxed">
              An evaluation never pays out. {became ? `Payouts arrive on ${became}, the account it became, and are allocated there.` : "Payouts arrive on the funded account it leads to."}
            </p>
          </Panel>
        </div>
      </>
    );
  }

  /* ── a funded or a personal account ── */
  const personal = account.capitalKind === "cash";
  const cash = personal ? personalCashFlow(periodEntries) : null;
  /* Funded: received payouts, refunds and other income in; costs out. Personal: money that reached the trader in; deposits and expenses out. */
  const inMinor = cash ? cash.withdrawnMinor + cash.creditsMinor : summary.moneyInMinor;
  const outMinor = cash ? cash.depositedMinor + cash.expensesMinor : summary.spentMinor;
  const months = (
    cash
      ? personalCashFlowByMonth(periodEntries, period, today).map((m) => ({ month: m.month, inMinor: m.withdrawnMinor + m.creditsMinor, outMinor: m.depositedMinor + m.expensesMinor }))
      : cashFlowByMonth(periodEntries, period, today).map((m) => ({ month: m.month, inMinor: m.inMinor, outMinor: m.outMinor }))
  ).map((m) => ({ key: m.month, label: monthLabel(m.month), long: `${monthLabel(m.month, "long")} ${m.month.slice(0, 4)}`, inMinor: m.inMinor, outMinor: m.outMinor }));

  const moneyCategory = personal ? "withdrawal" : "payout";
  const moneyRows = periodEntries.filter((e) => e.category === moneyCategory);
  const counted = moneyRows.filter((e) => (personal ? e.withdrawal?.status === "completed" : e.payout?.status === "received"));
  const countedMinor = counted.reduce((a, e) => a + e.amountMinor, 0);

  const allocatedInPeriod = allocation.allocated.filter((a) => inPeriod(a.payout.occurredOn, period));
  const totals = allocationTotals(allocatedInPeriod);
  const parts = colourSegments(totals.categories.map((c) => ({ key: c.key, label: c.label, amountMinor: c.amountMinor })));
  const waitingMinor = allocation.unallocated.reduce((a, e) => a + e.amountMinor, 0);
  const noun = personal ? "withdrawal" : "payout";

  return (
    <>
      <FinanceShellExpected shown />
      {remember}
      <FinanceHeader view={header} />
      <div className="mt-5 grid gap-4 xl:grid-cols-12 xl:gap-5">
        <Panel title="Month by month" className="xl:col-span-8">
          <div className="flex flex-wrap gap-x-10 gap-y-3 tabular-nums">
            {/* A personal account's money moving is never coloured as a gain or a loss. */}
            <Figure label={personal ? "Taken out" : "Came in"} value={money(inMinor, currency)} tone={personal ? "plain" : "in"} />
            <Figure label={personal ? "Put in and spent" : "Went out"} value={money(outMinor, currency)} tone={personal ? "plain" : "out"} />
            <Figure label={personal ? "Net cash flow" : "Net"} value={signed(inMinor - outMinor, currency)} tone={personal ? "plain" : inMinor - outMinor >= 0 ? "in" : "out"} />
          </div>
          <MonthChart months={months} currency={currency} personal={personal} />
          <p className="text-faint mt-3 text-[0.75rem]">
            {personal
              ? "Above the line: withdrawals that reached you, and refunds or other income. Below: deposits and expenses. Not trading P&L."
              : "Above the line: received payouts, refunds and other income. Below: costs. Pending payouts are not counted."}{" "}
            {period.label}.
          </p>
        </Panel>
        <Panel title={personal ? "Withdrawals" : "Payouts"} className="xl:col-span-4" action={<TextLink href={ctx.href(personal ? "withdrawals" : "payouts")}>All {personal ? "withdrawals" : "payouts"}</TextLink>}>
          {moneyRows.length ? (
            <>
              <p className="text-text text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] tabular-nums">{money(countedMinor, currency)}</p>
              <p className="text-faint text-[0.75rem]">{personal ? `${plural(counted.length, "withdrawal")} completed` : `${plural(counted.length, "payout")} received, your share`}</p>
              <div className="mt-4">
                <Rows rows={moneyRows.slice(0, 5).map((e) => rowOf(e, personal))} empty="" more={moneyRows.length > 5 ? moneyRows.length - 5 : undefined} />
              </div>
            </>
          ) : (
            <Rows rows={[]} empty={personal ? "No withdrawals in this period." : "No payouts in this period."} />
          )}
        </Panel>
        <Panel title={personal ? "Expenses" : "Where it went"} className="xl:col-span-4">
          <Categories rows={categories} totalMinor={summary.spentMinor} count={costs.length} currency={currency} empty={personal ? "No expenses in this period." : "No costs in this period."} />
        </Panel>
        <Panel title="Allocation" className="xl:col-span-4" action={<TextLink href={ctx.href("allocation")}>Allocate</TextLink>}>
          <AllocationGlance
            waiting={allocation.unallocated.length}
            waitingMinor={waitingMinor}
            waitingHref={ctx.href("allocation", allocation.unallocated[0] ? { extra: { payout: allocation.unallocated[0].id } } : {})}
            noun={noun}
            parts={parts}
            totalMinor={totals.totalMinor}
            currency={currency}
          />
        </Panel>
        <Panel title="Latest" className="xl:col-span-4" action={allTransactions}>
          <Rows rows={periodEntries.slice(0, 5).map((e) => rowOf(e, personal))} empty="Nothing recorded in this period." />
        </Panel>
      </div>
    </>
  );
}

/**
 * One record as a row that opens it: costs red with a minus, money in green with a plus, a
 * personal account's own capital moving plain; pending, rejected and cancelled shown struck
 * through and never counted. Payouts and withdrawals say whether they are allocated.
 */
function ledgerRow(ctx: FinanceContext, entry: FinanceEntry, personal: boolean, allocated: ReadonlySet<string>): LedgerRow {
  const currency = ctx.account.currency;
  const pending = entry.payout?.status === "pending" || entry.withdrawal?.status === "pending";
  const refused = entry.payout?.status === "rejected" || entry.withdrawal?.status === "cancelled";
  const counted = !pending && !refused;
  const transfer = entry.direction === "transfer";
  const tone = !counted ? "muted" : transfer && personal ? "plain" : entry.direction === "out" ? "out" : transfer ? "plain" : "in";
  const amount = transfer ? money(entry.amountMinor, currency) : `${entry.direction === "out" ? "−" : "+"}${money(entry.amountMinor, currency)}`;
  const source = entry.category === "payout" || entry.category === "withdrawal";
  const status: LedgerRow["status"] = pending
    ? { text: "Pending, not counted", tone: "caution" }
    : refused
      ? { text: entry.payout ? "Rejected" : "Cancelled", tone: "faint" }
      : source
        ? allocated.has(entry.id)
          ? { text: "Allocated", tone: "muted" }
          : { text: "To allocate", tone: "caution" }
        : null;
  return {
    id: entry.id,
    on: entry.occurredOn,
    text: entry.description || FINANCE_CATEGORY_LABELS[entry.category],
    status,
    amount,
    tone,
    href: ctx.href("transactions", { extra: { edit: entry.id } }),
  };
}
