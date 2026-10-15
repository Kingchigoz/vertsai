import { AllocationView } from "@/components/app/finance/AllocationView";
import { FinanceHeader } from "@/components/app/finance/FinanceHeader";
import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";
import { allocationState } from "@/lib/trading/finance-metrics";
import { inPeriod } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, paramOf, requireTab, resolveFinanceContext } from "../../finance-context";
import { financeHeaderView } from "../../finance-standing";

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
  /* No accounts: the workspace draws the first-run that sends the trader to create one. */
  if (!isFinanceContext(ctx)) return null;
  requireTab(ctx, "allocation");

  const { account, period } = ctx;
  const data = await loadFinance(ctx);
  const header = await financeHeaderView(ctx, data, "allocation");

  /* An evaluation keeps the tab, as guidance: it has nothing to allocate until it is funded. */
  if (account.capitalKind === "evaluation") {
    return (
      <>
        <FinanceHeader view={header} />
        <div className={cn(glass.tile, "mt-5 max-w-2xl px-6 py-8")}>
          <p className="text-text text-[1.0625rem] font-medium">Allocation is for payouts</p>
          <p className="text-muted mt-2 text-[0.875rem] leading-relaxed">
            Only funded accounts receive payouts, so there is nothing on {account.name} to allocate. Choose a funded account above.
          </p>
        </div>
      </>
    );
  }

  const currency = account.currency;
  const state = allocationState(data.entries, data.allocations);
  const allocated = state.allocated.filter((a) => inPeriod(a.payout.occurredOn, period));

  return (
    <>
      <FinanceHeader view={header} />
      <div aria-hidden="true" className="h-5" />
      <AllocationView
        account={{ id: account.id, name: account.name, propFirm: account.propFirm, currency }}
        unallocated={state.unallocated}
        awaiting={state.awaiting}
        allocated={allocated}
        plan={data.plan}
        initialPayout={paramOf(ctx.params, "payout") || null}
        moneyKind={account.capitalKind === "cash" ? "withdrawal" : "payout"}
      />
    </>
  );
}
