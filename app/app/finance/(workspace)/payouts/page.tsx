
import { FinanceHeader } from "@/components/app/finance/FinanceHeader";
import { MoneyFlowView, type AllocationMark } from "@/components/app/finance/MoneyFlowView";
import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";
import { acceptsPayouts } from "@/lib/trading/finance";
import { allocationState, entriesInPeriod } from "@/lib/trading/finance-metrics";

import { isFinanceContext, loadFinance, paramOf, requireTab, resolveFinanceContext } from "../../finance-context";
import { financeHeaderView } from "../../finance-standing";

export const metadata = { title: "Payouts · Finance" };

export default async function PayoutsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance/payouts");
  /* No accounts: the workspace draws the first-run that sends the trader to create one. */
  if (!isFinanceContext(ctx)) return null;
  requireTab(ctx, "payouts");

  const { account, period } = ctx;
  const data = await loadFinance(ctx);
  const header = await financeHeaderView(ctx, data, "payouts");

  /* An evaluation keeps the tab, as guidance: payouts arrive on the funded account it leads to. */
  if (!acceptsPayouts(account)) {
    return (
      <>
        <FinanceHeader view={header} />
        <div className={cn(glass.tile, "mt-5 max-w-2xl px-6 py-8")}>
          <p className="text-text text-[1.0625rem] font-medium">Payouts are not applicable to this account</p>
          <p className="text-muted mt-2 text-[0.875rem] leading-relaxed">
            An evaluation does not pay out. Payouts are recorded on the funded account it leads to.
          </p>
        </div>
      </>
    );
  }

  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const rows = periodEntries.filter((e) => e.category === "payout");
  const state = allocationState(data.entries, data.allocations);
  const marks: Record<string, AllocationMark> = {};
  for (const p of state.unallocated) marks[p.id] = "unallocated";
  for (const a of state.allocated) marks[a.payout.id] = a.reconciles ? "allocated" : "needs-attention";

  return (
    <>
      <FinanceHeader view={header} />
      <div aria-hidden="true" className="h-5" />
      <MoneyFlowView
        kind="payout"
        account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
        entries={rows}
        allocation={marks}
        today={ctx.today}
        initialAdd={paramOf(ctx.params, "add") === "payout"}
        allocationHref={ctx.href("allocation")}
      />
    </>
  );
}
