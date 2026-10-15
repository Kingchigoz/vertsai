import "server-only";

import { getAccount, listAccountsLinkedTo } from "@/lib/firestore/accounts";
import { readLinkedSourceEntries } from "@/lib/firestore/finance";
import {
  allocationState,
  breakEven,
  breakEvenSince,
  checkBreakEvenSource,
  entriesInPeriod,
  linkedAcquisition,
  personalCashFlow,
  summarize,
  type LinkedAcquisition,
} from "@/lib/trading/finance-metrics";
import { FINANCE_PERIODS, FINANCE_PERIOD_LABELS, describePeriod } from "@/lib/trading/finance-period";

import { FINANCE_TABS, tabsFor, type FinanceTab } from "./finance-tabs";
import type { FinanceContext, loadFinance } from "./finance-context";
import type { FinanceHeaderView } from "@/components/app/finance/FinanceHeader";

type Finance = Awaited<ReturnType<typeof loadFinance>>;

/**
 * The account's break-even inputs, read narrowly: the one source evaluation and the funded
 * accounts that share it. The same reads Overview has always made; shared so the header and
 * Overview can never disagree.
 */
export async function readLinked(ctx: FinanceContext): Promise<LinkedAcquisition> {
  const { account } = ctx;
  if (account.capitalKind !== "funded" || !account.sourceAccountId) return { state: "none" };
  const [sourceAccount, sharing] = await Promise.all([
    getAccount(ctx.uid, account.sourceAccountId),
    listAccountsLinkedTo(ctx.uid, account.sourceAccountId),
  ]);
  const source = checkBreakEvenSource(account, sourceAccount ? [sourceAccount] : []);
  if (source.ok) return linkedAcquisition(account, source.source, await readLinkedSourceEntries(ctx.uid, source.source), sharing);
  if (source.state === "excluded") return source;
  return { state: "none" };
}

/**
 * Everything the Finance header shows (approved redesign, King 2026-10-14): the account and
 * its switcher, one line on what it is, its standing all time, the tabs with a note only where
 * something waits, and the period. Serializable, so the loading frame can draw the same header.
 */
export async function financeHeaderView(ctx: FinanceContext, data: Finance, tab: FinanceTab, linked?: LinkedAcquisition): Promise<FinanceHeaderView> {
  const { account, period } = ctx;
  const currency = account.currency;

  let standing: FinanceHeaderView["standing"];
  let line: string;
  if (account.capitalKind === "funded") {
    const link = linked ?? (await readLinked(ctx));
    const even = breakEven(data.entries, link);
    standing = {
      kind: "funded",
      currency,
      investedMinor: even.investedMinor,
      recoveredMinor: even.recoveredMinor,
      remainingMinor: even.remainingMinor,
      surplusMinor: even.surplusMinor,
      progress: even.progress,
      since: breakEvenSince(data.entries, link),
      source: link.state === "included" ? { name: link.sourceName, costMinor: link.acquisitionMinor } : null,
      excluded: link.state === "excluded" ? `${link.sourceName} is not included. ${link.reason}` : null,
    };
    const sourceName = link.state !== "none" ? link.sourceName : null;
    line = sourceName ? `Funded account, from the evaluation ${sourceName}.` : "Funded account.";
  } else if (account.capitalKind === "evaluation") {
    const attempts = [...data.evaluations].sort((a, b) => a.startedOn.localeCompare(b.startedOn) || a.createdAt.localeCompare(b.createdAt));
    const passed = attempts.findIndex((e) => e.status === "passed");
    const became = (await listAccountsLinkedTo(ctx.uid, account.id)).find((a) => a.capitalKind === "funded")?.name ?? null;
    standing = { kind: "evaluation", currency, spentMinor: summarize(data.entries).spentMinor, attempts: attempts.length, passedOn: passed >= 0 ? passed + 1 : null, became };
    line = became ? `Evaluation, became ${became}.` : "Evaluation.";
  } else {
    const cash = personalCashFlow(data.entries);
    standing = { kind: "cash", currency, netMinor: cash.netMinor, depositedMinor: cash.depositedMinor, withdrawnMinor: cash.withdrawnMinor, expensesMinor: cash.expensesMinor };
    line = "Personal account, your own capital.";
  }

  /* A note beside a tab only when something waits on the trader: no plain counts (King). */
  const inPeriod = entriesInPeriod(data.entries, period);
  const toAllocate = allocationState(data.entries, data.allocations).unallocated.length;
  const pendingPayouts = inPeriod.filter((e) => e.category === "payout" && e.payout?.status === "pending").length;
  const pendingWithdrawals = inPeriod.filter((e) => e.category === "withdrawal" && e.withdrawal?.status === "pending").length;
  const note = (id: FinanceTab): FinanceHeaderView["tabs"][number]["note"] =>
    id === "allocation" && toAllocate > 0
      ? { text: `${toAllocate} to do`, warn: true }
      : id === "payouts" && pendingPayouts > 0
        ? { text: `${pendingPayouts} pending` }
        : id === "withdrawals" && pendingWithdrawals > 0
          ? { text: `${pendingWithdrawals} pending` }
          : null;

  return {
    accountId: account.id,
    name: account.name,
    line,
    standing,
    tab,
    tabs: tabsFor(account.capitalKind).map((id) => ({ id, label: FINANCE_TABS.find((t) => t.id === id)!.label, href: ctx.href(id), note: note(id) })),
    period: { key: period.key, label: period.label, described: describePeriod(period) },
    periods: FINANCE_PERIODS.map((key) => ({ key, label: FINANCE_PERIOD_LABELS[key], href: ctx.href(tab, { period: key }) })),
    excluded: data.excludedCount > 0 ? { count: data.excludedCount, currency } : null,
  };
}
