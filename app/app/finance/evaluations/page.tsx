import Link from "next/link";
import { ClipboardCheck, Coins, Flag, Target, Trophy } from "lucide-react";

import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { MonthlyBars } from "@/components/app/finance/FinanceCharts";
import { FinanceMetric, FinancePanel, FinanceShell, PanelEmpty } from "@/components/app/finance/FinanceChrome";
import { ExcludedNotice } from "@/components/app/finance/FinanceLedger";
import { BreakdownRows, Donut, ShareBar } from "@/components/app/finance/FinanceParts";
import { EvaluationsView, type EvaluationRow } from "@/components/app/finance/EvaluationsView";
import { money, percent } from "@/components/app/finance/format";
import { listAccountDays } from "@/lib/firestore/account-days";
import { formatCapital } from "@/lib/trading/money";
import { FINANCE_CATEGORY_LABELS, acceptsEvaluations, isAcquisitionCategory, type Evaluation } from "@/lib/trading/finance";
import { entriesInPeriod, evaluationCostMinor, evaluationSummary } from "@/lib/trading/finance-metrics";
import { inPeriod, monthLabel, monthsBetween } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, paramOf, resolveFinanceContext, shellLinks } from "../finance-context";

export const metadata = { title: "Evaluations · Finance" };

/**
 * Days with at least one trade inside each evaluation's own dates.
 *
 * Read from the account's day rollup, never estimated. Unknown (null) when the rollup has
 * not been built for this account, or when the evaluation began before the earliest day
 * the capped read returned.
 */
async function daysTradedFor(uid: string, generation: string | null | undefined, accountId: string, evaluations: readonly Evaluation[], today: string) {
  const out = new Map<string, number | null>();
  if (!generation) {
    for (const e of evaluations) out.set(e.id, null);
    return out;
  }
  let days: { tradingDay: string; trades: number }[] = [];
  let truncated = false;
  try {
    ({ days, truncated } = await listAccountDays(uid, accountId, generation));
  } catch {
    for (const e of evaluations) out.set(e.id, null);
    return out;
  }
  const earliest = days[0]?.tradingDay;
  for (const e of evaluations) {
    if (truncated && earliest && e.startedOn < earliest) {
      out.set(e.id, null);
      continue;
    }
    const end = e.endedOn ?? today;
    out.set(e.id, days.filter((d) => d.trades > 0 && d.tradingDay >= e.startedOn && d.tradingDay <= end).length);
  }
  return out;
}

export default async function EvaluationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance/evaluations");
  if (!isFinanceContext(ctx)) return <FinanceFirstRun theme={ctx.theme} createHref="/app/accounts/new" />;

  const { account, accounts, period } = ctx;
  const shell = {
    theme: ctx.theme,
    title: "Evaluations",
    description: "What each challenge on this account cost, and how it ended.",
    accounts,
    account,
    period,
    ...shellLinks(ctx, "evaluations"),
  };

  if (!acceptsEvaluations(account)) {
    const source = account.sourceAccountId ? accounts.find((a) => a.id === account.sourceAccountId && a.capitalKind === "evaluation") : undefined;
    return (
      <FinanceShell {...shell}>
        <div className="bg-surface border-line max-w-2xl rounded-2xl border px-6 py-8">
          <p className="text-text text-[1.0625rem] font-medium">Evaluations are recorded on evaluation accounts</p>
          <p className="text-muted mt-2 text-[0.875rem] leading-relaxed">
            {account.capitalKind === "funded"
              ? "This is a funded account. Its own activation and reset costs are in Transactions."
              : "A personal account has no evaluations."}
          </p>
          {source ? (
            <Link href={ctx.href("evaluations", { account: source.id })} className="text-text underline decoration-line-strong underline-offset-4 hover:decoration-current focus-visible:outline-accent mt-4 inline-block rounded text-[0.875rem] font-medium focus-visible:outline-2 ">
              Open {source.name}, the evaluation this account came from
            </Link>
          ) : null}
        </div>
      </FinanceShell>
    );
  }

  const data = await loadFinance(ctx);
  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const evaluations = data.evaluations.filter((e) => inPeriod(e.startedOn, period));
  const funded = accounts.filter((a) => a.sourceAccountId === account.id && a.capitalKind === "funded");
  const s = evaluationSummary(evaluations, periodEntries, funded.length);
  const days = await daysTradedFor(ctx.uid, account.dayRollupGeneration, account.id, evaluations, ctx.today);

  const rows: EvaluationRow[] = evaluations.map((evaluation) => {
    const fee = data.entries.find((e) => e.id === evaluation.feeEntryId);
    const linked = data.entries.filter((e) => e.evaluationId === evaluation.id && e.id !== evaluation.feeEntryId);
    return {
      evaluation,
      feeMinor: fee?.amountMinor ?? 0,
      totalCostMinor: evaluationCostMinor(evaluation.id, data.entries),
      linkedCount: linked.length,
      daysTraded: days.get(evaluation.id) ?? null,
    };
  });

  const acquisition = periodEntries.filter((e) => e.direction === "out" && isAcquisitionCategory(e.category));
  const firstMonth = period.from ?? acquisition.map((e) => e.occurredOn).sort()[0];
  const spend = firstMonth
    ? monthsBetween(firstMonth, period.to ?? ctx.today).map((month) => ({
        month,
        label: monthLabel(month),
        longLabel: `${monthLabel(month, "long")} ${month.slice(0, 4)}`,
        amountMinor: acquisition.filter((e) => e.occurredOn.startsWith(month)).reduce((sum, e) => sum + e.amountMinor, 0),
      }))
    : [];

  const results = [
    { key: "passed", label: "Passed", amountMinor: s.passed, color: "var(--fin-1)" },
    { key: "failed", label: "Failed", amountMinor: s.failed, color: "var(--fin-other)" },
    { key: "active", label: "Active", amountMinor: s.active, color: "var(--fin-4)" },
  ];
  const costs = (["evaluation", "reset", "activation"] as const).map((c, i) => ({
    key: c,
    label: FINANCE_CATEGORY_LABELS[c],
    amountMinor: s.costByCategory[c],
    color: [`var(--fin-1)`, `var(--fin-2)`, `var(--fin-3)`][i],
  }));

  return (
    <FinanceShell {...shell}>
      {data.excludedCount > 0 ? <ExcludedNotice count={data.excludedCount} currency={currency} /> : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <FinanceMetric icon={Coins} label="Evaluation costs" value={money(s.costMinor, currency)} detail="Fees, resets, activations" />
        <FinanceMetric icon={ClipboardCheck} label="Attempts" value={String(s.attempts)} detail={`${s.passed} passed, ${s.failed} failed, ${s.active} active`} />
        <FinanceMetric icon={Target} label="Pass rate" value={s.passRate === null ? "Undecided" : percent(s.passRate)} tone={s.passRate === null ? "unavailable" : "plain"} detail="Of passed and failed" />
        <FinanceMetric icon={Flag} label="Average per attempt" value={s.averagePerAttemptMinor === null ? "Unavailable" : money(s.averagePerAttemptMinor, currency)} tone={s.averagePerAttemptMinor === null ? "unavailable" : "plain"} detail="Costs per attempt" />
        <FinanceMetric
          icon={Trophy}
          label="Cost per funded account"
          value={s.averagePerFundedMinor === null ? "None linked" : money(s.averagePerFundedMinor, currency)}
          tone={s.averagePerFundedMinor === null ? "unavailable" : "plain"}
          detail={s.fundedCount === 0 ? "No linked funded account" : `Across ${s.fundedCount} linked funded account${s.fundedCount === 1 ? "" : "s"}`}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <FinancePanel title="Evaluation spend by month" className="lg:col-span-2 xl:col-span-1">
          {s.costMinor > 0 ? (
            <MonthlyBars data={spend} currency={currency} label={`Evaluation costs by month, ${period.label.toLowerCase()}`} seriesLabel="Evaluation costs" height={170} />
          ) : (
            <PanelEmpty title="No evaluation costs in this period" />
          )}
        </FinancePanel>
        <FinancePanel title="Evaluation results">
          {s.attempts > 0 ? (
            <div className="flex items-center gap-5">
              <Donut segments={results} size={116} thickness={12} centre={String(s.attempts)} caption={s.attempts === 1 ? "Attempt" : "Attempts"} label="Evaluation results" />
              <ul className="flex min-w-0 flex-1 flex-col gap-2 text-[0.8125rem]">
                {results.map((r) => (
                  <li key={r.key} className="flex items-center gap-2">
                    <span aria-hidden="true" className="size-2 shrink-0 rounded-[3px]" style={{ background: r.color }} />
                    <span className="text-muted flex-1">{r.label}</span>
                    <span className="text-text tabular-nums">{r.amountMinor}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <PanelEmpty title="No evaluations started in this period" />
          )}
        </FinancePanel>
        <FinancePanel title="Costs by type">
          {s.costMinor > 0 ? (
            <div className="flex flex-1 flex-col justify-between gap-4">
              <BreakdownRows rows={costs} currency={currency} total={s.costMinor} />
              <ShareBar parts={costs} label="Evaluation costs by type" />
            </div>
          ) : (
            <PanelEmpty title="No costs in this period" />
          )}
        </FinancePanel>
      </div>

      <div className="mt-5">
        <EvaluationsView
          account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
          rows={rows}
          accountSize={account.accountSizeMinor ? formatCapital({ minor: account.accountSizeMinor, currency }) : null}
          today={ctx.today}
          initialAdd={paramOf(ctx.params, "add") === "evaluation"}
        />
      </div>
    </FinanceShell>
  );
}
