
import { FinanceHeader } from "@/components/app/finance/FinanceHeader";
import { MoneyFlowView, type AllocationMark } from "@/components/app/finance/MoneyFlowView";
import { allocationState, entriesInPeriod } from "@/lib/trading/finance-metrics";

import { isFinanceContext, loadFinance, paramOf, requireTab, resolveFinanceContext } from "../../finance-context";
import { financeHeaderView } from "../../finance-standing";

export const metadata = { title: "Withdrawals · Finance" };

/**
 * A personal account's withdrawals: the trader's own money taken out of it, and where it
 * went next. Every figure is from the account's own ledger; a withdrawal still on its way is
 * shown as pending and is not counted as withdrawn until it is completed.
 */
export default async function WithdrawalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance/withdrawals");
  /* No accounts: the workspace draws the first-run that sends the trader to create one. */
  if (!isFinanceContext(ctx)) return null;
  requireTab(ctx, "withdrawals");

  const { account, period } = ctx;
  const data = await loadFinance(ctx);
  const header = await financeHeaderView(ctx, data, "withdrawals");
  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const rows = periodEntries.filter((e) => e.category === "withdrawal");
  const state = allocationState(data.entries, data.allocations);
  const marks: Record<string, AllocationMark> = {};
  for (const p of state.unallocated) marks[p.id] = "unallocated";
  for (const a of state.allocated) marks[a.payout.id] = a.reconciles ? "allocated" : "needs-attention";

  return (
    <>
      <FinanceHeader view={header} />
      <div aria-hidden="true" className="h-5" />
      <MoneyFlowView
        kind="withdrawal"
        account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
        entries={rows}
        allocation={marks}
        today={ctx.today}
        initialAdd={paramOf(ctx.params, "add") === "withdrawal"}
        allocationHref={ctx.href("allocation")}
      />
    </>
  );
}
