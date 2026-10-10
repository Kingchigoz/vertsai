/**
 * What Vertsai Finance tells the coach: a bounded Finance sheet a conversation starts with.
 *
 * ─── Finance computes, the coach interprets ──────────────────────────────────────
 *
 * Every money figure here comes from Finance's own functions (lib/trading/finance-metrics):
 * payout, withdrawal, cash-flow, evaluation and allocation summaries, all-time, one account at
 * a time, in that account's currency. This module only chooses which of those figures a
 * conversation needs and words them. It never adds, subtracts or divides money itself, and
 * it never combines two accounts.
 *
 * The one thing it does count is trades: how many were taken, and Vertsai's own net result for
 * them, in the seven days before and after a payout or withdrawal. That is a trading tally,
 * the same kind every fact sheet makes (lib/coach-facts), placed beside Finance's dates. The
 * money figures in it are trade results, never payouts.
 *
 * ─── Not proactive ───────────────────────────────────────────────────────────────
 *
 * The sheet is the coach's to use when Finance is relevant, and the instructions say when that
 * is (lib/coach-ai). It is not shown beside the conversation: the trader keeps these figures in
 * Finance, and a trade review should not read like a statement.
 *
 * Pure: the caller reads the records (lib/firestore/coach-finance) and passes them in.
 */

import { CAPITAL_KIND_LABELS, type TradingAccount } from "./trading/accounts.ts";
import { FINANCE_CATEGORY_LABELS, isAllocatableSource, isCompletedWithdrawal, isReceivedPayout, type Evaluation, type FinanceEntry } from "./trading/finance.ts";
import { allocationState, allocationTotals, evaluationSummary, partitionByCurrency, payoutSummary, personalCashFlow, summarize, withdrawalSummary } from "./trading/finance-metrics.ts";
import { formatMoney, formatPnl, money } from "./trading/money.ts";
import type { PayoutAllocation } from "./trading/payout-allocation.ts";
import type { Trade } from "./trading/trades.ts";
import { addDays, shortDay, type FactRow, type FactSection, type FactSheet } from "./coach-room.ts";

export type FinanceAccount = Pick<TradingAccount, "id" | "name" | "capitalKind" | "currency">;

export interface AccountFinanceRecords {
  entries: readonly FinanceEntry[];
  evaluations: readonly Evaluation[];
  allocations: readonly PayoutAllocation[];
  /** Records Finance could not read: excluded from every figure, and said so. */
  malformedCount: number;
}

/** The dates a conversation is about, for placing Finance events around it. */
export interface FinanceWindow {
  from: string;
  to: string;
  noun: "trade" | "day" | "week";
}

/** Trades on the account in the seven days either side of one payout or withdrawal. */
export interface AroundEvent {
  event: FinanceEntry;
  before: readonly Pick<Trade, "status" | "netPnlMinor" | "currency">[];
  after: readonly Pick<Trade, "status" | "netPnlMinor" | "currency">[];
  /** A read stopped at its limit: the counts would be partial, so none are given. */
  truncated: boolean;
}

/** How far before and after an event its trading is counted, in calendar days, the event day excluded. */
export const AROUND_DAYS = 7;
/** At most this many recent payouts or withdrawals get before-and-after rows. */
export const AROUND_EVENTS_MAX = 4;
/** Finance events listed around the conversation's dates, and how far back they are looked for. */
export const NEAR_EVENTS_MAX = 6;
export const NEAR_LOOKBACK_DAYS = 14;
/** Accounts a trader-wide conversation gets a Finance summary for; the rest are counted. */
export const FINANCE_ACCOUNTS_MAX = 4;

const computed = (label: string, value: string, tone: FactRow["tone"] = null): FactRow => ({ label, value, tone, source: "computed" });
const record = (label: string, value: string): FactRow => ({ label, value, tone: null, source: "record" });
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const amount = (minor: number, currency: string) => formatMoney(money(minor, currency));

/** "Wed 30 Sep", with the year when it is not the year of `today`. */
export function financeDate(date: string, today: string): string {
  return date.slice(0, 4) === today.slice(0, 4) ? shortDay(date) : `${shortDay(date)} ${date.slice(0, 4)}`;
}

/** Whole days from one civil date to another. Vertsai's count, so the coach never works it out. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function accountTitle(account: FinanceAccount): string {
  return `${account.name} (${CAPITAL_KIND_LABELS[account.capitalKind]})`;
}

/** One allocation's lines, as Finance stored them: the trader's own categories and Finance's amounts. */
function allocationLines(allocation: PayoutAllocation): string {
  return allocation.lines.map((line) => `${line.label} ${amount(line.amountMinor, allocation.currency)}`).join(", ");
}

/**
 * The allocation rows for a payout or withdrawal account: how the latest one was split, and,
 * once more than one has been, Finance's totals across every allocation that still adds up.
 */
function allocationRows(entries: readonly FinanceEntry[], allocations: readonly PayoutAllocation[], noun: "payout" | "withdrawal", currency: string): FactRow[] {
  const state = allocationState(entries, allocations);
  const latest = entries.filter(isAllocatableSource).sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest) return [];
  const rows: FactRow[] = [];
  const allocated = state.allocated.find((item) => item.payout.id === latest.id);
  if (!allocated) rows.push(record(`Latest ${noun}'s allocation`, "Not allocated yet"));
  else if (!allocated.reconciles) rows.push(record(`Latest ${noun}'s allocation`, `No longer adds up to the ${noun}, so Finance doesn't count it`));
  else rows.push(record(`Latest ${noun}'s allocation`, allocationLines(allocated.allocation)));

  const reconciled = state.allocated.filter((item) => item.reconciles);
  if (reconciled.length > 1) {
    const totals = allocationTotals(reconciled);
    const top = totals.categories.slice(0, 4).map((category) => `${category.label} ${amount(category.amountMinor, currency)}`);
    if (totals.categories.length > 4) top.push(`${plural(totals.categories.length - 4, "more category", "more categories")}`);
    rows.push(computed(`Allocated across ${plural(reconciled.length, noun)}, all time`, top.join(", ")));
  }
  return rows;
}

function fundedRows(records: AccountFinanceRecords, entries: readonly FinanceEntry[], currency: string, today: string): FactRow[] {
  const payouts = payoutSummary(entries);
  const rows: FactRow[] = [];
  rows.push(computed("Payouts received, all time", payouts.receivedCount ? `${plural(payouts.receivedCount, "payout")}, ${amount(payouts.totalMinor, currency)}` : "None yet"));
  if (payouts.latest) rows.push(record("Latest payout received", `${financeDate(payouts.latest.occurredOn, today)}, ${amount(payouts.latest.amountMinor, currency)}`));
  if (payouts.pendingCount) rows.push(computed("Payouts pending", `${plural(payouts.pendingCount, "payout")}, ${amount(payouts.pendingMinor, currency)}`));
  if (payouts.rejectedCount) rows.push(computed("Payouts rejected, all time", plural(payouts.rejectedCount, "payout")));
  rows.push(...allocationRows(entries, records.allocations, "payout", currency));
  const summary = summarize(entries);
  if (summary.spentMinor > 0) {
    rows.push(computed("Spent on the account, all time", amount(summary.spentMinor, currency)));
    rows.push(computed("Finance net, all time (money in less spent; not trading P&L)", formatPnl(money(summary.netMinor, currency)), summary.netMinor > 0 ? "gain" : summary.netMinor < 0 ? "loss" : null));
  }
  return rows;
}

function personalRows(records: AccountFinanceRecords, entries: readonly FinanceEntry[], currency: string, today: string): FactRow[] {
  const flow = personalCashFlow(entries);
  const withdrawals = withdrawalSummary(entries);
  const rows: FactRow[] = [];
  if (flow.depositCount) rows.push(computed("Deposited, all time", `${plural(flow.depositCount, "deposit")}, ${amount(flow.depositedMinor, currency)}`));
  rows.push(computed("Withdrawn, all time", withdrawals.completedCount ? `${plural(withdrawals.completedCount, "withdrawal")}, ${amount(withdrawals.totalMinor, currency)}` : "None yet"));
  if (withdrawals.latest) rows.push(record("Latest withdrawal", `${financeDate(withdrawals.latest.occurredOn, today)}, ${amount(withdrawals.latest.amountMinor, currency)}`));
  if (withdrawals.pendingCount) rows.push(computed("Withdrawals pending", `${plural(withdrawals.pendingCount, "withdrawal")}, ${amount(withdrawals.pendingMinor, currency)}`));
  rows.push(...allocationRows(entries, records.allocations, "withdrawal", currency));
  if (flow.expenseCount) rows.push(computed("Expenses, all time", amount(flow.expensesMinor, currency)));
  if (flow.depositCount || flow.withdrawalCount || flow.expenseCount) {
    rows.push(computed("Net cash flow, all time (not trading P&L)", formatPnl(money(flow.netMinor, currency))));
  }
  return rows;
}

function evaluationRows(records: AccountFinanceRecords, entries: readonly FinanceEntry[], currency: string): FactRow[] {
  const summary = evaluationSummary(records.evaluations, entries, 0);
  const rows: FactRow[] = [];
  if (summary.attempts) rows.push(computed("Evaluations, all time", `${summary.attempts} (${summary.passed} passed, ${summary.failed} failed, ${summary.active} active)`));
  if (summary.costMinor) {
    const parts = (["evaluation", "reset", "activation"] as const)
      .filter((category) => summary.costByCategory[category] > 0)
      .map((category) => `${category === "evaluation" ? "fees" : `${category}s`} ${amount(summary.costByCategory[category], currency)}`);
    rows.push(computed("Evaluation costs, all time", `${amount(summary.costMinor, currency)} (${parts.join(", ")})`));
  }
  const spent = summarize(entries).spentMinor;
  if (spent > summary.costMinor) rows.push(computed("Spent on the account, all time", amount(spent, currency)));
  return rows;
}

/** One account's Finance summary, or null when it keeps no Finance records at all. */
export function accountFinanceSection(account: FinanceAccount, records: AccountFinanceRecords, today: string): { section: FactSection; gaps: string[] } | null {
  if (records.entries.length === 0 && records.evaluations.length === 0 && records.malformedCount === 0) return null;
  const { counted, mismatched } = partitionByCurrency(records.entries, account.currency);
  const rows =
    account.capitalKind === "funded"
      ? fundedRows(records, counted, account.currency, today)
      : account.capitalKind === "cash"
        ? personalRows(records, counted, account.currency, today)
        : evaluationRows(records, counted, account.currency);
  const gaps: string[] = [];
  if (records.malformedCount) gaps.push(`${plural(records.malformedCount, "Finance record")} on ${account.name} couldn't be read and ${records.malformedCount === 1 ? "isn't" : "aren't"} counted.`);
  if (mismatched.length) gaps.push(`${plural(mismatched.length, "Finance record")} on ${account.name} ${mismatched.length === 1 ? "is" : "are"} in another currency and ${mismatched.length === 1 ? "isn't" : "aren't"} counted.`);
  return { section: { title: `Finance: ${accountTitle(account)}`, rows }, gaps };
}

/** What a dated Finance event was, in Finance's words: only events that are money actually moving. */
function eventLabel(entry: FinanceEntry, currency: string): string | null {
  if (entry.currency !== currency) return null;
  if (isReceivedPayout(entry)) return `Payout received, ${amount(entry.amountMinor, currency)}`;
  if (isCompletedWithdrawal(entry)) return `Withdrawal completed, ${amount(entry.amountMinor, currency)}`;
  if (entry.category === "deposit" || entry.category === "reset" || entry.category === "evaluation") return `${FINANCE_CATEGORY_LABELS[entry.category]}, ${amount(entry.amountMinor, currency)}`;
  return null;
}

/**
 * Finance events on the account from two weeks before the conversation's dates to their end,
 * newest first, each placed against those dates by Vertsai ("3 days before this day").
 */
export function nearEventsSection(account: FinanceAccount, entries: readonly FinanceEntry[], window: FinanceWindow, today: string): FactSection | null {
  const from = addDays(window.from, -NEAR_LOOKBACK_DAYS);
  const rows = entries
    .filter((entry) => entry.occurredOn >= from && entry.occurredOn <= window.to)
    .map((entry) => ({ entry, label: eventLabel(entry, account.currency) }))
    .filter((item): item is { entry: FinanceEntry; label: string } => item.label !== null)
    .sort((a, b) => b.entry.occurredOn.localeCompare(a.entry.occurredOn) || b.entry.createdAt.localeCompare(a.entry.createdAt))
    .slice(0, NEAR_EVENTS_MAX)
    .map(({ entry, label }) => {
      const before = daysBetween(entry.occurredOn, window.from);
      const when = before > 0 ? `${plural(before, "day")} before this ${window.noun}` : window.noun === "week" ? "during this week" : `on the day of this ${window.noun}`;
      return record(financeDate(entry.occurredOn, today), `${label}, ${when}`);
    });
  return rows.length ? { title: `Finance around this ${window.noun}`, rows } : null;
}

function tradeTally(trades: AroundEvent["before"], currency: string): string {
  if (trades.length === 0) return "no trades";
  const closed = trades.filter((trade) => trade.status === "closed" && trade.currency === currency);
  const open = trades.length - closed.length;
  let net:number|null=0;
  for(const trade of closed){if(trade.netPnlMinor === null){net=null;break;} net+=trade.netPnlMinor;if(!Number.isSafeInteger(net)){net=null;break;}}
  const parts = [plural(trades.length, "trade")];
  if (closed.length) parts.push(net === null ? `${closed.filter(t=>t.netPnlMinor !== null).length} of ${closed.length} outcomes known; trade-based comparison unavailable` : `net ${formatPnl(money(net, currency))}`);
  if (open) parts.push(`${open} not closed`);
  return parts.join(", ");
}

/**
 * Trading in the seven days before and after each recent payout or withdrawal: the evidence
 * for a relationship between money leaving the account and how the trader traded next. Only
 * given when there are at least two events, because one event shows nothing repeated.
 */
export function aroundEventsSection(account: FinanceAccount, around: readonly AroundEvent[], today: string): FactSection | null {
  if (around.length < 2) return null;
  const noun = account.capitalKind === "cash" ? "withdrawal" : "payout";
  const rows = around.slice(0, AROUND_EVENTS_MAX).map(({ event, before, after, truncated }) => {
    const label = `${noun[0].toUpperCase()}${noun.slice(1)} ${financeDate(event.occurredOn, today)}, ${amount(event.amountMinor, account.currency)}`;
    if (truncated) return computed(label, "Too many trades around it to count here");
    /* Days after that have actually passed, counted by Vertsai, so a window still open can't read as a full one. */
    const elapsed = Math.max(0, Math.min(AROUND_DAYS, daysBetween(event.occurredOn, today)));
    const afterLabel = elapsed >= AROUND_DAYS ? `${AROUND_DAYS} days after` : `only ${elapsed} of ${AROUND_DAYS} days after so far`;
    return computed(label, `${AROUND_DAYS} days before: ${tradeTally(before, account.currency)}; ${afterLabel}: ${tradeTally(after, account.currency)}`);
  });
  return { title: `Trading before and after each ${noun} (trade results, not ${noun}s)`, rows };
}

/** The payouts or withdrawals that get before-and-after rows: the most recent ones, newest first. */
export function eventsForAround(account: FinanceAccount, entries: readonly FinanceEntry[]): FinanceEntry[] {
  if (account.capitalKind === "evaluation") return [];
  return entries
    .filter((entry) => entry.currency === account.currency && isAllocatableSource(entry))
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, AROUND_EVENTS_MAX);
}

export const FINANCE_HEADLINE = "Vertsai Finance";

/** The Finance sheet for a conversation about one account. */
export function scopedFinanceSheet(
  account: FinanceAccount,
  records: AccountFinanceRecords,
  window: FinanceWindow | null,
  around: readonly AroundEvent[],
  today: string,
): FactSheet {
  const summary = accountFinanceSection(account, records, today);
  if (!summary) return { headline: FINANCE_HEADLINE, sections: [], gaps: [`No Finance records are kept for ${account.name}.`] };
  const sections: FactSection[] = [summary.section];
  const near = window ? nearEventsSection(account, partitionByCurrency(records.entries, account.currency).counted, window, today) : null;
  if (near) sections.push(near);
  const aroundSection = aroundEventsSection(account, around, today);
  if (aroundSection) sections.push(aroundSection);
  return { headline: FINANCE_HEADLINE, sections, gaps: summary.gaps };
}

/**
 * The Finance sheet for a trader-wide conversation: a summary per account that keeps Finance
 * records, most recently active first, at most FINANCE_ACCOUNTS_MAX, each under its own account.
 */
export function traderWideFinanceSheet(accounts: readonly { account: FinanceAccount; records: AccountFinanceRecords }[], today: string): FactSheet {
  const latest = (records: AccountFinanceRecords) => records.entries.reduce((max, entry) => (entry.occurredOn > max ? entry.occurredOn : max), "");
  const withRecords = accounts
    .map((item) => ({ ...item, summary: accountFinanceSection(item.account, item.records, today) }))
    .filter((item): item is typeof item & { summary: NonNullable<typeof item.summary> } => item.summary !== null)
    .sort((a, b) => latest(b.records).localeCompare(latest(a.records)));
  if (withRecords.length === 0) return { headline: FINANCE_HEADLINE, sections: [], gaps: ["No Finance records are kept for any of their accounts."] };
  const shown = withRecords.slice(0, FINANCE_ACCOUNTS_MAX);
  const gaps = shown.flatMap((item) => item.summary.gaps);
  if (withRecords.length > shown.length) gaps.push(`Finance on ${plural(withRecords.length - shown.length, "more account")} isn't shown here.`);
  return { headline: FINANCE_HEADLINE, sections: shown.map((item) => item.summary.section), gaps };
}

/** Splits trades read around an event into the days before it and the days after it, the event day excluded. */
export function splitAround<T extends { tradingDay: string }>(event: Pick<FinanceEntry, "occurredOn">, trades: readonly T[]): { before: T[]; after: T[] } {
  const from = addDays(event.occurredOn, -AROUND_DAYS);
  const to = addDays(event.occurredOn, AROUND_DAYS);
  return {
    before: trades.filter((trade) => trade.tradingDay >= from && trade.tradingDay < event.occurredOn),
    after: trades.filter((trade) => trade.tradingDay > event.occurredOn && trade.tradingDay <= to),
  };
}
