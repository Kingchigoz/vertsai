import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { FinancePanel, FinanceShell } from "@/components/app/finance/FinanceChrome";
import { ExcludedNotice } from "@/components/app/finance/FinanceLedger";
import { BreakdownRows, Donut, colourSegments } from "@/components/app/finance/FinanceParts";
import { TransactionsView } from "@/components/app/finance/TransactionsView";
import { money, signedMoney } from "@/components/app/finance/format";
import {
  COST_CATEGORIES,
  FINANCE_CATEGORY_LABELS,
  isFinanceCategory,
  transactionCategoriesFor,
} from "@/lib/trading/finance";
import { entriesInPeriod, personalCashFlow, summarize, type PersonalCashFlow } from "@/lib/trading/finance-metrics";
import { formatFinanceDate } from "@/lib/trading/finance-period";
import type { CapitalKind } from "@/lib/trading/accounts";

import { isFinanceContext, loadFinance, paramOf, resolveFinanceContext, shellLinks } from "../finance-context";

export const metadata = { title: "Transactions · Finance" };

const DESCRIPTION: Record<CapitalKind, string> = {
  evaluation: "Every evaluation fee, reset, activation, tool and refund recorded for this account.",
  funded: "Every payout, cost and refund recorded for this account.",
  cash: "Every deposit, withdrawal, expense and credit recorded for this account.",
};

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance/transactions");
  if (!isFinanceContext(ctx)) return <FinanceFirstRun theme={ctx.theme} createHref="/app/accounts/new" />;

  const { account, period } = ctx;
  const data = await loadFinance(ctx);
  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const summary = summarize(periodEntries);
  /* A personal account's money is its own capital moving; it is never summed as Money In / Money Out. */
  const cash = account.capitalKind === "cash" ? personalCashFlow(periodEntries) : null;
  const categories = transactionCategoriesFor(account.capitalKind);
  const requested = paramOf(ctx.params, "add");
  const initialAdd = requested === "transaction" ? categories[0] : isFinanceCategory(requested) && categories.includes(requested) ? requested : null;

  const spending = colourSegments(
    COST_CATEGORIES.map((c) => ({ key: c, label: FINANCE_CATEGORY_LABELS[c], amountMinor: summary.spentByCategory[c] }))
      .filter((s) => s.amountMinor > 0)
      .sort((a, b) => b.amountMinor - a.amountMinor),
  );
  const income = colourSegments(
    [
      ...(cash ? [] : [{ key: "payout", label: "Payouts", amountMinor: summary.payoutsMinor }]),
      { key: "refund", label: "Refunds", amountMinor: summary.refundsMinor },
      { key: "other_income", label: "Other income", amountMinor: summary.otherIncomeMinor },
    ].filter((s) => s.amountMinor > 0),
  );

  return (
    <FinanceShell
      theme={ctx.theme}
      title="Transactions"
      description={DESCRIPTION[account.capitalKind]}
      accounts={ctx.accounts}
      account={account}
      period={period}
      {...shellLinks(ctx, "transactions")}
    >
      {data.excludedCount > 0 ? <ExcludedNotice count={data.excludedCount} currency={currency} /> : null}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <TransactionsView
            account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
            entries={periodEntries}
            categories={categories}
            evaluations={data.evaluations.map((e) => ({ id: e.id, label: `Started ${formatFinanceDate(e.startedOn, "long")}` }))}
            today={ctx.today}
            initialAdd={initialAdd}
            evaluationsHref={ctx.href("evaluations")}
          />
        </div>

        <aside className="grid content-start gap-4 md:grid-cols-2 xl:grid-cols-1" aria-label="Summary">
          {cash ? <PersonalSummary cash={cash} currency={currency} /> : (
          <FinancePanel title="Summary" className="md:col-span-2 xl:col-span-1">
            <dl className="flex flex-col gap-2 text-[0.875rem]">
              <div className="flex justify-between gap-3"><dt className="text-muted">Money in</dt><dd className="text-text tabular-nums">{money(summary.moneyInMinor, currency)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Money out</dt><dd className="text-text tabular-nums">{money(summary.spentMinor, currency)}</dd></div>
              <div className="border-line flex justify-between gap-3 border-t pt-2">
                <dt className="text-text font-medium">Net result</dt>
                <dd className={summary.netMinor < 0 ? "text-error font-semibold tabular-nums" : summary.netMinor > 0 ? "text-(--fin-gain) font-semibold tabular-nums" : "text-text font-semibold tabular-nums"}>
                  {signedMoney(summary.netMinor, currency)}
                </dd>
              </div>
              {summary.pendingPayoutCount > 0 ? <p className="text-faint text-[0.75rem]">{money(summary.pendingPayoutsMinor, currency)} in pending payouts is not counted until received.</p> : null}
            </dl>
          </FinancePanel>
          )}

          <FinancePanel title={cash ? "Expenses by category" : "Spending by category"} bodyClassName="@container">
            {spending.length > 0 ? (
              <div className="flex flex-col gap-4 @[24rem]:flex-row @[24rem]:items-center">
                <Donut segments={spending} size={112} thickness={12} centre={money(summary.spentMinor, currency)} caption="Spent" label={cash ? "Expenses by category" : "Spending by category"} />
                <div className="min-w-0 flex-1"><BreakdownRows rows={spending} currency={currency} total={summary.spentMinor} dense /></div>
              </div>
            ) : (
              <p className="text-muted text-[0.8125rem]">{cash ? "No expenses in this period." : "No costs in this period."}</p>
            )}
          </FinancePanel>

          <FinancePanel title={cash ? "Refunds & other income" : "Income by type"} bodyClassName="@container">
            {income.length > 0 ? (
              <div className="flex flex-col gap-4 @[24rem]:flex-row @[24rem]:items-center">
                <Donut segments={income} size={112} thickness={12} centre={money(summary.moneyInMinor, currency)} caption="Received" label={cash ? "Refunds and other income" : "Income by type"} />
                <div className="min-w-0 flex-1"><BreakdownRows rows={income} currency={currency} total={summary.moneyInMinor} dense /></div>
              </div>
            ) : (
              <p className="text-muted text-[0.8125rem]">{cash ? "No refunds or other income in this period." : "No income in this period."}</p>
            )}
          </FinancePanel>
        </aside>
      </div>
    </FinanceShell>
  );
}

/**
 * A personal account's ledger summed by what each kind of record is. Net cash flow is
 * defined once, in finance-metrics, and is cash movement, never trading P&L, so it is not
 * coloured as a gain or a loss.
 */
function PersonalSummary({ cash, currency }: { cash: PersonalCashFlow; currency: string }) {
  const row = (label: string, value: string) => (
    <div className="flex justify-between gap-3"><dt className="text-muted">{label}</dt><dd className="text-text tabular-nums">{value}</dd></div>
  );
  return (
    <FinancePanel title="Cash flow" className="md:col-span-2 xl:col-span-1">
      <dl className="flex flex-col gap-2 text-[0.875rem]">
        {row("Deposited", money(cash.depositedMinor, currency))}
        {row("Withdrawn", money(cash.withdrawnMinor, currency))}
        {row("Expenses", money(cash.expensesMinor, currency))}
        {cash.creditsMinor > 0 ? row("Refunds & other income", money(cash.creditsMinor, currency)) : null}
        <div className="border-line flex justify-between gap-3 border-t pt-2">
          <dt className="text-text font-medium">Net cash flow</dt>
          <dd className="text-text font-semibold tabular-nums">{signedMoney(cash.netMinor, currency)}</dd>
        </div>
      </dl>
      <p className="text-faint mt-2 text-[0.75rem] leading-relaxed">
        {cash.creditsMinor > 0 ? "Withdrawn and credits, less deposits and expenses." : "Withdrawn, less deposits and expenses."} Cash movement, not trading P&amp;L.
        {cash.pendingWithdrawalCount > 0 ? ` ${money(cash.pendingWithdrawalMinor, currency)} pending is not counted until completed.` : ""}
      </p>
    </FinancePanel>
  );
}
