import { FinanceHeader } from "@/components/app/finance/FinanceHeader";
import { EvaluationsView, type EvaluationRow } from "@/components/app/finance/EvaluationsView";
import { listAccountDays } from "@/lib/firestore/account-days";
import { listAccountsLinkedTo } from "@/lib/firestore/accounts";
import { type Evaluation } from "@/lib/trading/finance";
import { entriesInPeriod, evaluationCostMinor, evaluationSummary } from "@/lib/trading/finance-metrics";
import { inPeriod } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, paramOf, requireTab, resolveFinanceContext } from "../../finance-context";
import { financeHeaderView } from "../../finance-standing";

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
  /* No accounts: the workspace draws the first-run that sends the trader to create one. */
  if (!isFinanceContext(ctx)) return null;
  requireTab(ctx, "evaluations");

  const { account, period } = ctx;

  /* The funded accounts that came from this evaluation, read narrowly alongside its records. */
  const [data, linked] = await Promise.all([loadFinance(ctx), listAccountsLinkedTo(ctx.uid, account.id)]);
  const header = await financeHeaderView(ctx, data, "evaluations");
  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const evaluations = data.evaluations.filter((e) => inPeriod(e.startedOn, period));
  const funded = linked.filter((a) => a.capitalKind === "funded");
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

  return (
    <>
      <FinanceHeader view={header} />
      <div aria-hidden="true" className="h-5" />
      <EvaluationsView
        account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
        rows={rows}
        summary={{ attempts: s.attempts, passed: s.passed, failed: s.failed, passRate: s.passRate, costMinor: s.costMinor }}
        became={funded[0]?.name ?? null}
        today={ctx.today}
        initialAdd={paramOf(ctx.params, "add") === "evaluation"}
        initialEdit={paramOf(ctx.params, "edit") || null}
      />
    </>
  );
}
