import Link from "next/link";
import { ArrowDownToLine, CalendarCheck, Hourglass, ListChecks } from "lucide-react";

import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { MonthlyBars } from "@/components/app/finance/FinanceCharts";
import { FinanceMetric, FinancePanel, FinanceShell, PanelEmpty } from "@/components/app/finance/FinanceChrome";
import { ExcludedNotice } from "@/components/app/finance/FinanceLedger";
import { ShareBar } from "@/components/app/finance/FinanceParts";
import type { AllocationMark } from "@/components/app/finance/PayoutsView";
import { WithdrawalsView } from "@/components/app/finance/WithdrawalsView";
import { money } from "@/components/app/finance/format";
import { allocationState, completedWithdrawalsByMonth, entriesInPeriod, withdrawalSummary } from "@/lib/trading/finance-metrics";
import { formatFinanceDate, monthLabel } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, paramOf, requireTab, resolveFinanceContext, shellLinks } from "../finance-context";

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
  if (!isFinanceContext(ctx)) return <FinanceFirstRun theme={ctx.theme} createHref="/app/accounts/new" />;
  requireTab(ctx, "withdrawals");

  const { account, period } = ctx;
  const data = await loadFinance(ctx);
  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const summary = withdrawalSummary(periodEntries);
  const withdrawals = periodEntries.filter((e) => e.category === "withdrawal");
  const state = allocationState(data.entries, data.allocations);
  const marks: Record<string, AllocationMark> = {};
  for (const w of state.unallocated) marks[w.id] = "unallocated";
  for (const a of state.allocated) marks[a.payout.id] = a.reconciles ? "allocated" : "needs-attention";
  const inPeriod = new Set(withdrawals.map((w) => w.id));
  const unallocated = state.unallocated.filter((w) => inPeriod.has(w.id));
  const unallocatedMinor = unallocated.reduce((sum, w) => sum + w.amountMinor, 0);
  const allocatedMinor = summary.totalMinor - unallocatedMinor;
  const history = completedWithdrawalsByMonth(periodEntries, period, ctx.today).map((m) => ({
    ...m,
    label: monthLabel(m.month),
    longLabel: `${monthLabel(m.month, "long")} ${m.month.slice(0, 4)}`,
  }));

  return (
    <FinanceShell
      theme={ctx.theme}
      title="Withdrawals"
      description="Money you take out of this account, and where it goes next."
      accounts={ctx.accounts}
      account={account}
      period={period}
      {...shellLinks(ctx, "withdrawals")}
    >
      {data.excludedCount > 0 ? <ExcludedNotice count={data.excludedCount} currency={currency} /> : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <FinanceMetric icon={ArrowDownToLine} label="Total withdrawn" value={money(summary.totalMinor, currency)} detail="Completed withdrawals only" />
        <FinanceMetric
          icon={ListChecks}
          label="Withdrawals"
          value={String(summary.completedCount)}
          detail={summary.pendingCount > 0 ? `${summary.pendingCount} pending, ${money(summary.pendingMinor, currency)}` : "Completed"}
        />
        <FinanceMetric
          icon={Hourglass}
          label="Unallocated"
          value={unallocated.length === 0 ? "None" : money(unallocatedMinor, currency)}
          tone={unallocated.length === 0 ? "unavailable" : "plain"}
          detail={unallocated.length === 0 ? (summary.completedCount > 0 ? "Every withdrawal is allocated" : "Nothing to allocate yet") : `${unallocated.length} waiting to be allocated`}
        />
        <FinanceMetric
          icon={CalendarCheck}
          label="Last withdrawal"
          value={summary.latest ? money(summary.latest.amountMinor, currency) : "None yet"}
          tone={summary.latest ? "plain" : "unavailable"}
          detail={summary.latest ? formatFinanceDate(summary.latest.occurredOn, "long") : "None completed in this period"}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <FinancePanel title="Withdrawals by month">
          {summary.completedCount > 0 ? (
            <MonthlyBars data={history} currency={currency} label={`Completed withdrawals by month, ${period.label.toLowerCase()}`} seriesLabel="Withdrawn" height={176} />
          ) : (
            <PanelEmpty title="No completed withdrawals in this period" body="Record a withdrawal when money leaves this account." />
          )}
        </FinancePanel>

        {/* Where the money went: how much of what was withdrawn has been given a purpose. */}
        <FinancePanel title="Where it went">
          {summary.completedCount > 0 ? (
            <div className="flex flex-1 flex-col gap-4">
              <div>
                <p className="text-text text-[1.25rem] font-semibold tabular-nums">{money(allocatedMinor, currency)}</p>
                <p className="text-muted text-[0.8125rem]">allocated of {money(summary.totalMinor, currency)} withdrawn</p>
              </div>
              <div className="flex flex-col gap-2">
                <ShareBar
                  parts={[
                    { key: "allocated", amountMinor: allocatedMinor, color: "var(--fin-1)" },
                    { key: "waiting", amountMinor: unallocatedMinor, color: "var(--fin-other)" },
                  ]}
                  label={`${money(allocatedMinor, currency)} allocated, ${money(unallocatedMinor, currency)} waiting to be allocated`}
                />
                <p className="text-muted flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem]" aria-hidden="true">
                  <span className="flex items-center gap-1.5"><span className="size-2 rounded-[3px] bg-(--fin-1)" />Allocated</span>
                  <span className="flex items-center gap-1.5"><span className="size-2 rounded-[3px] bg-(--fin-other)" />Waiting</span>
                </p>
              </div>
              <dl className="border-line flex flex-col gap-1.5 border-t pt-3 text-[0.8125rem]">
                <div className="flex justify-between gap-3"><dt className="text-muted">Waiting to be allocated</dt><dd className="text-text tabular-nums">{unallocated.length}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Pending</dt><dd className="text-text tabular-nums">{summary.pendingCount}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted">Cancelled</dt><dd className="text-text tabular-nums">{summary.cancelledCount}</dd></div>
              </dl>
              <Link
                href={ctx.href("allocation")}
                className="text-text focus-visible:outline-accent mt-auto self-start rounded text-small font-medium underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-2 max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
              >
                {unallocated.length > 0 ? "Allocate withdrawals" : "View allocation"}
              </Link>
            </div>
          ) : (
            <PanelEmpty title="Nothing to allocate yet" body="A completed withdrawal can be split into income, savings, taxes or whatever your plan says." />
          )}
        </FinancePanel>
      </div>

      <div className="mt-5">
        <WithdrawalsView
          account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
          withdrawals={withdrawals}
          allocation={marks}
          today={ctx.today}
          initialAdd={paramOf(ctx.params, "add") === "withdrawal"}
          allocationHref={ctx.href("allocation")}
        />
      </div>
    </FinanceShell>
  );
}
