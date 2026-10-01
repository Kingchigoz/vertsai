import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { AllocationView } from "@/components/app/finance/AllocationView";
import { FinancePanel, FinanceShell, PanelEmpty } from "@/components/app/finance/FinanceChrome";
import { ExcludedNotice } from "@/components/app/finance/FinanceLedger";
import { Donut } from "@/components/app/finance/FinanceParts";
import { categoryColour, money, percent } from "@/components/app/finance/format";
import { allocationState, allocationTotals } from "@/lib/trading/finance-metrics";
import { inPeriod } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, paramOf, requireTab, resolveFinanceContext, shellLinks } from "../finance-context";

export const metadata = { title: "Allocation · Finance" };

/**
 * Allocation: how received payouts are split.
 *
 * It creates no payout of its own. It reads the account's received payouts from the one
 * ledger and joins each to its allocation, if it has one; anything without one is
 * unallocated, whatever period is selected, because an unallocated payout is work still to
 * do. History and the overview follow the period.
 */
export default async function AllocationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance/allocation");
  if (!isFinanceContext(ctx)) return <FinanceFirstRun theme={ctx.theme} createHref="/app/accounts/new" />;
  requireTab(ctx, "allocation");

  const { account, period } = ctx;
  const shell = {
    theme: ctx.theme,
    title: "Allocation",
    description:
      account.capitalKind === "cash"
        ? "Decide where each withdrawal goes, by your own plan."
        : "Decide where each payout goes: income, savings, taxes and your next evaluations.",
    accounts: ctx.accounts,
    account,
    period,
    ...shellLinks(ctx, "allocation"),
  };

  /* An evaluation keeps the tab, as guidance: it has nothing to allocate until it is funded. */
  if (account.capitalKind === "evaluation") {
    return (
      <FinanceShell {...shell}>
        <div className="bg-surface border-line max-w-2xl rounded-2xl border px-6 py-8">
          <p className="text-text text-[1.0625rem] font-medium">Allocation is for payouts</p>
          <p className="text-muted mt-2 text-[0.875rem] leading-relaxed">
            Only funded accounts receive payouts, so there is nothing on {account.name} to allocate. Choose a funded account above.
          </p>
        </div>
      </FinanceShell>
    );
  }

  const data = await loadFinance(ctx);
  const currency = account.currency;
  const state = allocationState(data.entries, data.allocations);
  const allocated = state.allocated.filter((a) => inPeriod(a.payout.occurredOn, period));
  const totals = allocationTotals(allocated);
  const segments = totals.categories.map((c) => ({ ...c, color: categoryColour(c.key) }));
  const needsAttention = allocated.filter((a) => !a.reconciles).length;

  const overview = (
    <FinancePanel title="Allocation overview" action={<span className="text-faint text-[0.8125rem]">{period.label}</span>}>
      {totals.totalMinor > 0 ? (
        <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
          <Donut segments={segments} size={148} thickness={15} centre={money(totals.totalMinor, currency)} caption="Allocated" label={`Allocated ${account.capitalKind === "cash" ? "withdrawals" : "payouts"} by category`} />
          <table className="w-full text-[0.875rem]">
            <caption className="sr-only">Allocated amounts by category, {period.label.toLowerCase()}</caption>
            <thead className="sr-only"><tr><th scope="col">Category</th><th scope="col">Share</th><th scope="col">Amount</th></tr></thead>
            <tbody>
              {segments.map((s) => (
                <tr key={s.key}>
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                    <span className="flex items-center gap-2.5">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                      <span className="text-muted">{s.label}</span>
                    </span>
                  </th>
                  <td className="text-faint py-1.5 pr-4 text-right tabular-nums">{percent(s.share)}</td>
                  <td className="text-text py-1.5 text-right tabular-nums">{money(s.amountMinor, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <PanelEmpty title="Nothing allocated in this period" body="The overview is built from saved allocations only." />
      )}
      {needsAttention > 0 ? (
        <p className="text-faint mt-3 text-[0.75rem]">{needsAttention} allocation{needsAttention === 1 ? " does" : "s do"} not reconcile with {needsAttention === 1 ? "its" : "their"} {account.capitalKind === "cash" ? "withdrawal" : "payout"} and {needsAttention === 1 ? "is" : "are"} left out of this total.</p>
      ) : null}
    </FinancePanel>
  );

  return (
    <FinanceShell {...shell}>
      {data.excludedCount > 0 ? <ExcludedNotice count={data.excludedCount} currency={currency} /> : null}
      <AllocationView
        account={{ id: account.id, name: account.name, propFirm: account.propFirm, currency }}
        unallocated={state.unallocated}
        awaiting={state.awaiting}
        allocated={allocated}
        plan={data.plan}
        overview={overview}
        initialPayout={paramOf(ctx.params, "payout") || null}
        moneyKind={account.capitalKind === "cash" ? "withdrawal" : "payout"}
      />
    </FinanceShell>
  );
}
