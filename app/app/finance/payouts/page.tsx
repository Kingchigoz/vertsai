import { CalendarCheck, Landmark, Scale, Trophy, Wallet } from "lucide-react";

import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { MonthlyBars } from "@/components/app/finance/FinanceCharts";
import { FinanceMetric, FinancePanel, FinanceShell, PanelEmpty } from "@/components/app/finance/FinanceChrome";
import { ExcludedNotice } from "@/components/app/finance/FinanceLedger";
import { PayoutsView, type AllocationMark } from "@/components/app/finance/PayoutsView";
import { money } from "@/components/app/finance/format";
import { acceptsPayouts } from "@/lib/trading/finance";
import { allocationState, entriesInPeriod, payoutSummary, receivedPayoutsByMonth } from "@/lib/trading/finance-metrics";
import { formatFinanceDate, monthLabel } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, paramOf, resolveFinanceContext, shellLinks } from "../finance-context";

export const metadata = { title: "Payouts · Finance" };

export default async function PayoutsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance/payouts");
  if (!isFinanceContext(ctx)) return <FinanceFirstRun theme={ctx.theme} createHref="/app/accounts/new" />;

  const { account, period } = ctx;
  const shell = {
    theme: ctx.theme,
    title: "Payouts",
    description: "What the firm has paid you from this account, and what is still on its way.",
    accounts: ctx.accounts,
    account,
    period,
    ...shellLinks(ctx, "payouts"),
  };

  if (!acceptsPayouts(account)) {
    return (
      <FinanceShell {...shell}>
        <div className="bg-surface border-line max-w-2xl rounded-2xl border px-6 py-8">
          <p className="text-text text-[1.0625rem] font-medium">Payouts are not applicable to this account</p>
          <p className="text-muted mt-2 text-[0.875rem] leading-relaxed">
            {account.capitalKind === "evaluation"
              ? "An evaluation does not pay out. Payouts are recorded on the funded account it leads to."
              : "A personal account's withdrawals are your own money moving, not a payout from a firm, so they are not recorded here."}
          </p>
        </div>
      </FinanceShell>
    );
  }

  const data = await loadFinance(ctx);
  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const summary = payoutSummary(periodEntries);
  const payouts = periodEntries.filter((e) => e.category === "payout");
  const state = allocationState(data.entries, data.allocations);
  const marks: Record<string, AllocationMark> = {};
  for (const p of state.unallocated) marks[p.id] = "unallocated";
  for (const a of state.allocated) marks[a.payout.id] = a.reconciles ? "allocated" : "needs-attention";
  const history = receivedPayoutsByMonth(periodEntries, period, ctx.today).map((m) => ({
    ...m,
    label: monthLabel(m.month),
    longLabel: `${monthLabel(m.month, "long")} ${m.month.slice(0, 4)}`,
  }));
  const unallocatedInPeriod = state.unallocated.filter((p) => payouts.includes(p));

  return (
    <FinanceShell {...shell}>
      {data.excludedCount > 0 ? <ExcludedNotice count={data.excludedCount} currency={currency} /> : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <FinanceMetric icon={Landmark} label="Total payouts" value={money(summary.totalMinor, currency)} detail={`${summary.receivedCount} received, your share`} />
        <FinanceMetric icon={Scale} label="Average payout" value={summary.averageMinor === null ? "Unavailable" : money(summary.averageMinor, currency)} tone={summary.averageMinor === null ? "unavailable" : "plain"} detail={summary.averageMinor === null ? "No payouts received yet" : "Per received payout"} />
        <FinanceMetric
          icon={Trophy}
          label="Largest payout"
          value={summary.largest ? money(summary.largest.amountMinor, currency) : "Unavailable"}
          tone={summary.largest ? "plain" : "unavailable"}
          detail={summary.largest ? formatFinanceDate(summary.largest.occurredOn, "long") : "No payouts received yet"}
        />
        <FinanceMetric
          icon={CalendarCheck}
          label="Pending"
          value={summary.pendingCount === 0 ? "None" : money(summary.pendingMinor, currency)}
          tone={summary.pendingCount === 0 ? "unavailable" : "plain"}
          detail={summary.pendingCount === 0 ? "Nothing waiting on the firm" : `${summary.pendingCount} requested, not yet counted`}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <FinancePanel title="Payout history">
          {summary.receivedCount > 0 ? (
            <MonthlyBars data={history} currency={currency} label={`Received payouts by month, ${period.label.toLowerCase()}`} seriesLabel="Received" height={176} />
          ) : (
            <PanelEmpty title="No payouts received in this period" />
          )}
        </FinancePanel>
        <FinancePanel title="Latest payout">
          <div className="flex flex-1 flex-col gap-4">
            {summary.latest ? (
              <div className="flex items-center gap-3">
                <span className="bg-surface-raised text-muted flex size-10 shrink-0 items-center justify-center rounded-xl">
                  <Wallet className="size-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-faint text-[0.75rem]">Most recent received</p>
                  <p className="text-text text-[1.25rem] font-semibold tabular-nums">{money(summary.latest.amountMinor, currency)}</p>
                  <p className="text-muted truncate text-[0.8125rem]">{summary.latest.description}, {formatFinanceDate(summary.latest.occurredOn, "long")}</p>
                </div>
              </div>
            ) : (
              <p className="text-muted text-[0.875rem]">No payout received in this period yet.</p>
            )}
            <dl className="border-line flex flex-col gap-1.5 border-t pt-3 text-[0.8125rem]">
              <div className="flex justify-between"><dt className="text-muted">Pending</dt><dd className="text-text tabular-nums">{summary.pendingCount}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Rejected</dt><dd className="text-text tabular-nums">{summary.rejectedCount}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Waiting to be allocated</dt><dd className="text-text tabular-nums">{unallocatedInPeriod.length}</dd></div>
            </dl>
          </div>
        </FinancePanel>
      </div>

      <div className="mt-5">
        <PayoutsView
          account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
          payouts={payouts}
          allocation={marks}
          today={ctx.today}
          initialAdd={paramOf(ctx.params, "add") === "payout"}
          allocationHref={ctx.href("allocation")}
        />
      </div>
    </FinanceShell>
  );
}
