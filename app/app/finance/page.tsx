import Link from "next/link";
import { ArrowRight, ArrowUpRight, Landmark, Percent, Scale } from "lucide-react";

import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { CashFlowChart, CashFlowLegend } from "@/components/app/finance/FinanceCharts";
import { FinanceMetric, FinancePanel, FinanceShell, PanelEmpty, PanelLink } from "@/components/app/finance/FinanceChrome";
import { ExcludedNotice, LedgerTable } from "@/components/app/finance/FinanceLedger";
import { Badge, BreakdownRows, Donut, Missing, ShareBar, colourSegments } from "@/components/app/finance/FinanceParts";
import { money, percent, signedMoney } from "@/components/app/finance/format";
import { readLinkedSourceEntries } from "@/lib/firestore/finance";
import { COST_CATEGORIES, FINANCE_CATEGORY_LABELS, acceptsPayouts } from "@/lib/trading/finance";
import {
  allocationState,
  allocationTotals,
  breakEven,
  cashFlowByMonth,
  checkBreakEvenSource,
  entriesInPeriod,
  evaluationSummary,
  linkedAcquisition,
  payoutSummary,
  summarize,
  type BreakEven,
  type LinkedAcquisition,
} from "@/lib/trading/finance-metrics";
import { inPeriod, monthLabel } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, resolveFinanceContext, shellLinks } from "./finance-context";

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

  if (!isFinanceContext(ctx)) {
    return <FinanceFirstRun theme={ctx.theme} createHref="/app/accounts/new" />;
  }

  const { account, accounts, period, today } = ctx;
  const data = await loadFinance(ctx);
  const currency = account.currency;
  const accountSelect = <CalendarAccountSelect accounts={accounts} account={account} href={(next) => ctx.href("overview", { account: next.account })} />;

  if (data.entries.length === 0 && data.evaluations.length === 0 && data.excludedCount === 0) {
    const createHref =
      account.capitalKind === "evaluation"
        ? ctx.href("evaluations", { extra: { add: "evaluation" } })
        : ctx.href("transactions", { extra: { add: account.capitalKind === "funded" ? "payout" : "transaction" } });
    return <FinanceFirstRun theme={ctx.theme} createHref={createHref} accountSelect={accountSelect} />;
  }

  const periodEntries = entriesInPeriod(data.entries, period);
  const summary = summarize(periodEntries);
  const flow = cashFlowByMonth(periodEntries, period, today).map((m) => ({
    ...m,
    label: monthLabel(m.month),
    longLabel: `${monthLabel(m.month, "long")} ${m.month.slice(0, 4)}`,
  }));

  const funded = account.capitalKind === "funded";
  let linked: LinkedAcquisition = { state: "none" };
  if (funded) {
    const source = checkBreakEvenSource(account, accounts);
    if (source.ok) linked = linkedAcquisition(account, source.source, await readLinkedSourceEntries(ctx.uid, source.source), accounts);
    else if (source.state === "excluded") linked = source;
  }
  const even = funded ? breakEven(data.entries, linked) : null;

  const allocation = allocationState(data.entries, data.allocations);
  const allocatedInPeriod = allocation.allocated.filter((a) => inPeriod(a.payout.occurredOn, period));

  const netTone = summary.netMinor > 0 ? "gain" : summary.netMinor < 0 ? "loss" : "plain";

  return (
    <FinanceShell
      theme={ctx.theme}
      title="Your trading finances"
      description="What this account costs, what it pays out, and the business behind your trading."
      accounts={accounts}
      account={account}
      period={period}
      {...shellLinks(ctx, "overview")}
    >
      {data.excludedCount > 0 ? <ExcludedNotice count={data.excludedCount} currency={currency} /> : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <FinanceMetric icon={ArrowUpRight} label="Total spent" value={money(summary.spentMinor, currency)} detail={`${periodEntries.filter((e) => e.direction === "out").length} costs in ${period.label.toLowerCase()}`} />
        <FinanceMetric
          icon={Landmark}
          label="Total payouts"
          value={funded ? money(summary.payoutsMinor, currency) : "Not applicable"}
          tone={funded ? "plain" : "unavailable"}
          detail={funded ? (summary.pendingPayoutCount > 0 ? `${money(summary.pendingPayoutsMinor, currency)} pending, not counted` : "Received payouts, your share") : "Payouts are recorded on funded accounts"}
        />
        <FinanceMetric icon={Scale} label="Net result" value={signedMoney(summary.netMinor, currency)} tone={netTone} detail="Money in minus money out" />
        <FinanceMetric
          icon={Percent}
          label="ROI"
          value={summary.roi === null ? "Unavailable" : percent(summary.roi, { signed: true })}
          tone={summary.roi === null ? "unavailable" : summary.roi > 0 ? "gain" : summary.roi < 0 ? "loss" : "plain"}
          detail={summary.roi === null ? "Nothing spent in this period" : "Net result ÷ total spent"}
        />
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <FinancePanel title="Net cash flow" className="md:col-span-2 xl:col-span-1" action={<CashFlowLegend className="hidden sm:flex" />}>
          {flow.some((m) => m.inMinor !== 0 || m.outMinor !== 0) ? (
            <CashFlowChart data={flow} currency={currency} label={`Net cash flow, ${period.label.toLowerCase()}`} height={150} heightClassName="h-[150px] xl:h-[clamp(150px,calc(100dvh-760px),clamp(300px,calc(100vw-1500px),460px))]" showLegend={false} />
          ) : (
            <PanelEmpty title="No money moved in this period" body="Choose a longer period, or record a cost or payout." />
          )}
        </FinancePanel>

        <MoneyInPanel summary={summary} currency={currency} />
        <MoneyOutPanel summary={summary} currency={currency} />
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,0.9fr)]">
        <FinancePanel title="Recent transactions" action={<PanelLink href={ctx.href("transactions")}>View all</PanelLink>}>
          {periodEntries.length > 0 ? (
            <LedgerTable entries={periodEntries.slice(0, 8)} visibleRows={5} currency={currency} caption="Most recent transactions in this period" />
          ) : (
            <PanelEmpty title="Nothing recorded in this period" />
          )}
        </FinancePanel>

        {account.capitalKind === "evaluation" ? (
          <EvaluationPanel ctx={ctx} data={data} periodEntries={periodEntries} />
        ) : funded ? (
          <PayoutPanel ctx={ctx} periodEntries={periodEntries} currency={currency} />
        ) : (
          <FinancePanel title="Evaluation performance">
            <PanelEmpty title="Not applicable" body="A personal account has no evaluations. Record them on the evaluation account they belong to." />
          </FinancePanel>
        )}

        <FinancePanel title="Payout allocation" action={funded ? <PanelLink href={ctx.href("allocation")}>View all</PanelLink> : undefined}>
          {!acceptsPayouts(account) ? (
            <PanelEmpty title="Not applicable" body="Only funded accounts receive payouts to allocate." />
          ) : (
            <AllocationSummary allocated={allocatedInPeriod} unallocatedCount={allocation.unallocated.length} currency={currency} allocateHref={ctx.href("allocation")} />
          )}
        </FinancePanel>

        <FinancePanel title="Account break-even">
          {even ? (
            <BreakEvenSummary even={even} currency={currency} />
          ) : (
            <PanelEmpty
              title="Not applicable"
              body={account.capitalKind === "evaluation" ? "Break-even is measured on the funded account this evaluation leads to." : "Break-even compares a funded account's costs with its payouts."}
            />
          )}
        </FinancePanel>
      </div>
    </FinanceShell>
  );
}

type Summary = ReturnType<typeof summarize>;

function MoneyInPanel({ summary, currency }: { summary: Summary; currency: string }) {
  const rows = [
    { key: "payout", label: "Payouts", amountMinor: summary.payoutsMinor, color: "var(--fin-1)" },
    { key: "refund", label: "Refunds", amountMinor: summary.refundsMinor, color: "var(--fin-4)" },
    { key: "other_income", label: "Other income", amountMinor: summary.otherIncomeMinor, color: "var(--fin-2)" },
  ];
  return (
    <FinancePanel title="Money in" action={<span className="text-text text-[1rem] font-semibold tabular-nums">{money(summary.moneyInMinor, currency)}</span>}>
      {summary.moneyInMinor > 0 ? (
        <div className="flex flex-1 flex-col justify-between gap-4">
          <BreakdownRows rows={rows} currency={currency} total={summary.moneyInMinor} />
          <ShareBar parts={rows} label="Share of money in by type" />
        </div>
      ) : (
        <PanelEmpty title="Nothing received in this period" body={summary.pendingPayoutCount > 0 ? `${money(summary.pendingPayoutsMinor, currency)} in pending payouts is not counted until received.` : undefined} />
      )}
    </FinancePanel>
  );
}

function MoneyOutPanel({ summary, currency }: { summary: Summary; currency: string }) {
  const segments = colourSegments(
    COST_CATEGORIES.map((c) => ({ key: c, label: FINANCE_CATEGORY_LABELS[c], amountMinor: summary.spentByCategory[c] }))
      .filter((s) => s.amountMinor > 0)
      .sort((a, b) => b.amountMinor - a.amountMinor),
  );
  return (
    <FinancePanel title="Money out" action={<span className="text-text text-[1rem] font-semibold tabular-nums">{money(summary.spentMinor, currency)}</span>}>
      {segments.length > 0 ? (
        <div className="flex flex-1 flex-col justify-between gap-4">
          <BreakdownRows rows={segments} currency={currency} total={summary.spentMinor} />
          <ShareBar parts={segments} label="Share of money out by category" />
        </div>
      ) : (
        <PanelEmpty title="No costs in this period" />
      )}
    </FinancePanel>
  );
}

function Line({ label, value, strong = false }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
      <dt className="text-muted">{label}</dt>
      <dd className={strong ? "text-text font-medium tabular-nums" : "text-text tabular-nums"}>{value}</dd>
    </div>
  );
}

function EvaluationPanel({
  ctx,
  data,
  periodEntries,
}: {
  ctx: Parameters<typeof shellLinks>[0];
  data: Awaited<ReturnType<typeof loadFinance>>;
  periodEntries: ReturnType<typeof entriesInPeriod>;
}) {
  const inPeriodEvaluations = data.evaluations.filter((e) => inPeriod(e.startedOn, ctx.period));
  const fundedCount = ctx.accounts.filter((a) => a.sourceAccountId === ctx.account.id && a.capitalKind === "funded").length;
  const s = evaluationSummary(inPeriodEvaluations, periodEntries, fundedCount);
  const currency = ctx.account.currency;
  return (
    <FinancePanel title="Evaluation performance" action={<PanelLink href={ctx.href("evaluations")}>View all</PanelLink>}>
      {s.attempts === 0 && s.costMinor === 0 ? (
        <PanelEmpty title="No evaluations in this period" />
      ) : (
        <dl className="flex flex-col gap-1.5">
          <Line label="Attempts" value={s.attempts} />
          <Line label="Passed" value={s.passed} />
          <Line label="Failed" value={s.failed} />
          <Line label="Pass rate" value={s.passRate === null ? "Not decided yet" : percent(s.passRate)} strong />
          <div className="border-line my-1 border-t" />
          <Line label="Evaluation costs" value={money(s.costMinor, currency)} />
          <Line label="Average per attempt" value={s.averagePerAttemptMinor === null ? <Missing reason="No attempts" /> : money(s.averagePerAttemptMinor, currency)} />
          <Line label="Funded accounts linked" value={s.fundedCount} />
          <Line label="Cost per funded account" value={s.averagePerFundedMinor === null ? "None linked yet" : money(s.averagePerFundedMinor, currency)} />
        </dl>
      )}
    </FinancePanel>
  );
}

function PayoutPanel({ ctx, periodEntries, currency }: { ctx: Parameters<typeof shellLinks>[0]; periodEntries: ReturnType<typeof entriesInPeriod>; currency: string }) {
  const p = payoutSummary(periodEntries);
  return (
    <FinancePanel title="Payouts" action={<PanelLink href={ctx.href("payouts")}>View all</PanelLink>}>
      {p.receivedCount === 0 && p.pendingCount === 0 ? (
        <PanelEmpty title="No payouts in this period" />
      ) : (
        <dl className="flex flex-col gap-1.5">
          <Line label="Received" value={p.receivedCount} />
          <Line label="Total received" value={money(p.totalMinor, currency)} strong />
          <Line label="Average payout" value={p.averageMinor === null ? <Missing reason="No payouts received" /> : money(p.averageMinor, currency)} />
          <Line label="Largest payout" value={p.largest ? money(p.largest.amountMinor, currency) : <Missing reason="No payouts received" />} />
          <div className="border-line my-1 border-t" />
          <Line label="Pending" value={p.pendingCount === 0 ? "None" : `${money(p.pendingMinor, currency)} (${p.pendingCount})`} />
          <Line label="Rejected" value={p.rejectedCount} />
        </dl>
      )}
    </FinancePanel>
  );
}

function AllocationSummary({
  allocated,
  unallocatedCount,
  currency,
  allocateHref,
}: {
  allocated: ReturnType<typeof allocationState>["allocated"];
  unallocatedCount: number;
  currency: string;
  allocateHref: string;
}) {
  const totals = allocationTotals(allocated);
  const segments = colourSegments(totals.categories);
  return (
    <div className="flex flex-1 flex-col gap-3">
      {unallocatedCount > 0 ? (
        <Link href={allocateHref} className="border-caution/40 bg-caution/10 text-text hover:bg-caution/15 focus-visible:outline-accent flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[0.8125rem] transition-colors focus-visible:outline-2">
          <span>{unallocatedCount} payout{unallocatedCount === 1 ? "" : "s"} to allocate</span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}
      {totals.totalMinor > 0 ? (
        <div className="flex items-center gap-4">
          <Donut segments={segments} size={92} thickness={10} centre={money(totals.totalMinor, currency)} caption="Allocated" label="Allocated payouts by category" />
          <div className="min-w-0 flex-1">
            <ul className="flex flex-col gap-1.5">
              {segments.map((s) => (
                <li key={s.key} className="flex items-center gap-1.5 text-[0.75rem]">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                  <span className="text-muted min-w-0 flex-1 leading-snug">{s.label}</span>
                  <span className="text-faint tabular-nums">{percent(s.amountMinor / totals.totalMinor, { digits: 0 })}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : unallocatedCount === 0 ? (
        <PanelEmpty title="No allocated payouts in this period" body="Received payouts appear in Allocation, ready to be split." />
      ) : null}
    </div>
  );
}

function BreakEvenSummary({ even, currency }: { even: BreakEven; currency: string }) {
  const done = even.progress !== null && even.remainingMinor === 0;
  return (
    <div className="flex flex-1 flex-col gap-3">
      {even.progress === null ? (
        <PanelEmpty title="Nothing invested yet" body="Record this account's costs to measure break-even." />
      ) : (
        <>
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <p className="text-text text-[1.25rem] font-semibold tabular-nums">
                {done ? signedMoney(even.surplusMinor, currency) : money(even.remainingMinor, currency)}
              </p>
              <Badge tone={done ? "accent" : "muted"}>{done ? "Broken even" : `${percent(even.progress, { digits: 0 })} recovered`}</Badge>
            </div>
            <p className="text-faint text-[0.75rem]">{done ? "Beyond break-even, all time" : "Still to recover, all time"}</p>
          </div>
          <div aria-hidden="true" className="bg-surface-raised h-1.5 overflow-hidden rounded-full">
            <div className="bg-accent-deep h-full rounded-full [[data-theme=dark]_&]:bg-accent" style={{ width: `${Math.round(even.progress * 100)}%` }} />
          </div>
          <dl className="flex flex-col gap-1.5">
            <Line label="Own costs" value={money(even.ownSpentMinor, currency)} />
            {even.linked.state === "included" ? <Line label="Linked evaluation costs" value={money(even.linked.acquisitionMinor, currency)} /> : null}
            <Line label="Recovered" value={money(even.recoveredMinor, currency)} />
          </dl>
          <LinkedNote linked={even.linked} />
        </>
      )}
    </div>
  );
}

/** Says where the attributed cost came from, and that it is not a second expense. */
function LinkedNote({ linked }: { linked: LinkedAcquisition }) {
  if (linked.state === "none") return null;
  if (linked.state === "excluded") {
    return <p className="text-faint text-[0.75rem] leading-relaxed">Linked evaluation {linked.sourceName} is not included. {linked.reason}</p>;
  }
  return (
    <p className="text-faint text-[0.75rem] leading-relaxed">
      Includes the acquisition cost of {linked.sourceName}, the evaluation this account came from. It is attributed here, not spent again
      {linked.sharedWith.length > 0 ? `, and is also attributed to ${linked.sharedWith.join(", ")}` : ""}.
    </p>
  );
}
