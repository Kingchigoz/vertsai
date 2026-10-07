import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import { coachById, type CoachProfile } from "../lib/coach.ts";
import { CONTEXT_BUDGET, FINANCE_ACCOUNT_ASK, FINANCE_RULES, buildCoachPrompt, figuresNotInEvidence, systemInstruction } from "../lib/coach-ai.ts";
import * as intent from "../lib/coach-finance-intent.ts";
import * as coachFinance from "../lib/coach-finance.ts";
import {
  AROUND_DAYS,
  FINANCE_ACCOUNTS_MAX,
  NEAR_EVENTS_MAX,
  aroundEventsSection,
  daysBetween,
  eventsForAround,
  nearEventsSection,
  scopedFinanceSheet,
  splitAround,
  traderWideFinanceSheet,
  type AccountFinanceRecords,
  type FinanceAccount,
} from "../lib/coach-finance.ts";
import * as room from "../lib/coach-room.ts";
import type { FactSheet } from "../lib/coach-room.ts";
import type { Evaluation, FinanceEntry } from "../lib/trading/finance.ts";
import { allocationState, allocationTotals, payoutSummary, personalCashFlow, summarize, withdrawalSummary } from "../lib/trading/finance-metrics.ts";
import * as financePeriod from "../lib/trading/finance-period.ts";
import { formatMoney, formatPnl, money } from "../lib/trading/money.ts";
import type { PayoutAllocation } from "../lib/trading/payout-allocation.ts";

/*
 * Finance awareness: the coach is given Vertsai Finance's own figures for the accounts a
 * conversation is about, bounded and labelled, and told to leave Finance out unless it is
 * relevant. Nothing here computes money: every amount must be one Finance produced.
 */

const TODAY = "2026-10-06";
const funded: FinanceAccount = { id: "fund1", name: "QA Funded 50K", capitalKind: "funded", currency: "USD" };
const personal: FinanceAccount = { id: "cash1", name: "QA Personal", capitalKind: "cash", currency: "USD" };
const evaluation: FinanceAccount = { id: "eval1", name: "MAX50", capitalKind: "evaluation", currency: "USD" };

let n = 0;
function entry(over: Partial<FinanceEntry> & Pick<FinanceEntry, "category" | "occurredOn" | "amountMinor">): FinanceEntry {
  n += 1;
  const direction = over.category === "payout" || over.category === "refund" || over.category === "other_income" ? "in" : over.category === "deposit" || over.category === "withdrawal" ? "transfer" : "out";
  return {
    id: `e${n}`,
    direction,
    currency: "USD",
    description: "",
    notes: "",
    evaluationId: null,
    payout: over.category === "payout" ? { grossMinor: null, splitBps: null, status: "received" } : null,
    withdrawal: over.category === "withdrawal" ? { status: "completed" } : null,
    revision: 1,
    createdAt: `${over.occurredOn}T12:00:00.000Z`,
    updatedAt: `${over.occurredOn}T12:00:00.000Z`,
    ...over,
  } as FinanceEntry;
}
const payout = (occurredOn: string, amountMinor: number, status: "received" | "pending" | "rejected" = "received") =>
  entry({ category: "payout", occurredOn, amountMinor, payout: { grossMinor: null, splitBps: null, status } });
const withdrawal = (occurredOn: string, amountMinor: number, status: "completed" | "pending" | "cancelled" = "completed") =>
  entry({ category: "withdrawal", occurredOn, amountMinor, withdrawal: { status } });
const allocation = (payoutEntry: FinanceEntry, lines: [string, number][]): PayoutAllocation => ({
  payoutId: payoutEntry.id,
  currency: "USD",
  payoutAmountMinor: payoutEntry.amountMinor,
  mode: "amount",
  /* Basis points as Finance stores them: the lines' shares of the payout, summing to exactly 100%. */
  lines: lines.map(([label, amountMinor], i) => {
    const bps = i === lines.length - 1 ? 10_000 - lines.slice(0, -1).reduce((sum, [, a]) => sum + Math.round((a / payoutEntry.amountMinor) * 10_000), 0) : Math.round((amountMinor / payoutEntry.amountMinor) * 10_000);
    return { key: label.toLowerCase(), label, custom: false, bps, amountMinor };
  }),
  notes: "",
  allocatedAt: "2026-09-30T00:00:00.000Z",
  updatedAt: "2026-09-30T00:00:00.000Z",
  revision: 1,
});
const records = (entries: FinanceEntry[], over: Partial<AccountFinanceRecords> = {}): AccountFinanceRecords => ({ entries, evaluations: [], allocations: [], malformedCount: 0, ...over });
const rows = (sheet: FactSheet, title: string) => Object.fromEntries(sheet.sections.find((s) => s.title.startsWith(title))!.rows.map((r) => [r.label, r.value]));
const usd = (minor: number) => formatMoney(money(minor, "USD"));

/* Funded fixture: two received payouts (one allocated), one pending, one rejected, costs and a refund. */
const july = payout("2026-07-10", 90_000);
const sept = payout("2026-09-21", 100_000);
const fundedEntries = [
  july,
  sept,
  payout("2026-09-28", 60_000, "rejected"),
  payout("2026-10-02", 45_000, "pending"),
  entry({ category: "activation", occurredOn: "2026-06-05", amountMinor: 14_900 }),
  entry({ category: "platform_data", occurredOn: "2026-08-02", amountMinor: 1_500 }),
  entry({ category: "refund", occurredOn: "2026-08-25", amountMinor: 5_000 }),
];
const fundedAllocations = [allocation(sept, [["Savings", 40_000], ["Taxes", 25_000], ["Lifestyle", 35_000]]), allocation(july, [["Savings", 50_000], ["Taxes", 40_000]])];

describe("a funded account's Finance, as the coach is given it", () => {
  const sheet = scopedFinanceSheet(funded, records(fundedEntries, { allocations: fundedAllocations }), null, [], TODAY);
  const r = rows(sheet, "Finance: QA Funded 50K (Funded)");

  it("is Finance's own payout summary: received only, with pending and rejected apart", () => {
    const s = payoutSummary(fundedEntries);
    assert.equal(r["Payouts received, all time"], `2 payouts, ${usd(s.totalMinor)}`);
    assert.equal(r["Payouts received, all time"], "2 payouts, $1,900.00");
    assert.equal(r["Latest payout received"], "Mon 21 Sep, $1,000.00");
    assert.equal(r["Payouts pending"], "1 payout, $450.00");
    assert.equal(r["Payouts rejected, all time"], "1 payout");
  });

  it("says how the latest payout was allocated, and Finance's totals across allocations", () => {
    assert.equal(r["Latest payout's allocation"], "Savings $400.00, Taxes $250.00, Lifestyle $350.00");
    const totals = allocationTotals(allocationState(fundedEntries, fundedAllocations).allocated);
    assert.equal(r["Allocated across 2 payouts, all time"], totals.categories.map((c) => `${c.label} ${usd(c.amountMinor)}`).join(", "));
  });

  it("labels Finance's net so it can't pass for trading results", () => {
    const s = summarize(fundedEntries);
    assert.equal(r["Spent on the account, all time"], usd(s.spentMinor));
    assert.equal(r["Finance net, all time (money in less spent; not trading P&L)"], formatPnl(money(s.netMinor, "USD")));
  });

  it("says when the latest payout isn't allocated, or no longer adds up", () => {
    const none = rows(scopedFinanceSheet(funded, records(fundedEntries), null, [], TODAY), "Finance:");
    assert.equal(none["Latest payout's allocation"], "Not allocated yet");
    const stale = { ...fundedAllocations[0], payoutAmountMinor: 99_999 };
    const broken = rows(scopedFinanceSheet(funded, records(fundedEntries, { allocations: [stale] }), null, [], TODAY), "Finance:");
    assert.match(broken["Latest payout's allocation"], /No longer adds up to the payout/);
  });
});

describe("a personal account's and an evaluation's Finance", () => {
  it("counts only completed withdrawals as withdrawn, and calls net cash flow what it is", () => {
    const entries = [entry({ category: "deposit", occurredOn: "2026-08-01", amountMinor: 500_000 }), withdrawal("2026-09-01", 50_000), withdrawal("2026-09-20", 30_000, "pending"), withdrawal("2026-09-25", 10_000, "cancelled")];
    const r = rows(scopedFinanceSheet(personal, records(entries), null, [], TODAY), "Finance:");
    assert.equal(r["Deposited, all time"], "1 deposit, $5,000.00");
    assert.equal(r["Withdrawn, all time"], `1 withdrawal, ${usd(withdrawalSummary(entries).totalMinor)}`);
    assert.equal(r["Withdrawals pending"], "1 withdrawal, $300.00");
    assert.equal(r["Net cash flow, all time (not trading P&L)"], formatPnl(money(personalCashFlow(entries).netMinor, "USD")));
  });

  it("gives an evaluation's attempts and acquisition costs from Finance", () => {
    const evaluations = [{ id: "v1", status: "failed" }, { id: "v2", status: "active" }] as Evaluation[];
    const entries = [entry({ category: "evaluation", occurredOn: "2026-08-01", amountMinor: 9_700 }), entry({ category: "reset", occurredOn: "2026-08-14", amountMinor: 7_500 })];
    const r = rows(scopedFinanceSheet(evaluation, records(entries, { evaluations }), null, [], TODAY), "Finance:");
    assert.equal(r["Evaluations, all time"], "2 (0 passed, 1 failed, 1 active)");
    assert.equal(r["Evaluation costs, all time"], "$172.00 (fees $97.00, resets $75.00)");
  });

  it("says so when an account keeps no Finance records", () => {
    assert.deepEqual(scopedFinanceSheet(evaluation, records([]), null, [], TODAY), { headline: "Vertsai Finance", sections: [], gaps: ["No Finance records are kept for MAX50."] });
  });

  it("never counts a record in another currency or one it couldn't read, and says so", () => {
    const sheet = scopedFinanceSheet(funded, records([sept, { ...july, currency: "EUR" }], { malformedCount: 2 }), null, [], TODAY);
    assert.equal(rows(sheet, "Finance:")["Payouts received, all time"], "1 payout, $1,000.00");
    assert.deepEqual(sheet.gaps, ["2 Finance records on QA Funded 50K couldn't be read and aren't counted.", "1 Finance record on QA Funded 50K is in another currency and isn't counted."]);
  });
});

describe("Finance placed around what the conversation is about", () => {
  it("lists money that moved in the two weeks before, with the days counted by Vertsai", () => {
    const entries = [payout("2026-09-21", 100_000), payout("2026-09-28", 60_000, "rejected"), entry({ category: "platform_data", occurredOn: "2026-09-30", amountMinor: 1_500 }), payout("2026-08-01", 70_000)];
    const section = nearEventsSection(funded, entries, { from: "2026-09-24", to: "2026-09-24", noun: "day" }, TODAY)!;
    assert.deepEqual(section.rows.map((r) => [r.label, r.value]), [["Mon 21 Sep", "Payout received, $1,000.00, 3 days before this day"]], "only money actually moving, inside the window");
    assert.equal(daysBetween("2026-09-21", "2026-09-24"), 3);
  });

  it("names an event inside a week as during it, and keeps to a bounded list", () => {
    const many = Array.from({ length: NEAR_EVENTS_MAX + 3 }, (_, i) => withdrawal(`2026-09-${String(20 + i).padStart(2, "0")}`, 1_000));
    const section = nearEventsSection(personal, many, { from: "2026-09-28", to: "2026-10-04", noun: "week" }, TODAY)!;
    assert.equal(section.rows.length, NEAR_EVENTS_MAX);
    assert.match(section.rows[0].value, /during this week$/);
  });

  it("counts trading before and after each recent payout, the payout's own day left out", () => {
    const trades = [
      { tradingDay: "2026-09-14", status: "closed", netPnlMinor: 1_000, currency: "USD" },
      { tradingDay: "2026-09-21", status: "closed", netPnlMinor: 99_999, currency: "USD" },
      { tradingDay: "2026-09-22", status: "closed", netPnlMinor: -5_000, currency: "USD" },
      { tradingDay: "2026-09-23", status: "open", netPnlMinor: 0, currency: "USD" },
      { tradingDay: "2026-09-29", status: "closed", netPnlMinor: -2_000, currency: "USD" },
    ] as const;
    const { before, after } = splitAround({ occurredOn: "2026-09-21" }, trades);
    assert.deepEqual(before.map((t) => t.tradingDay), ["2026-09-14"]);
    assert.deepEqual(after.map((t) => t.tradingDay), ["2026-09-22", "2026-09-23"], `${AROUND_DAYS} days after, not the 8th`);
    const section = aroundEventsSection(funded, [{ event: sept, before, after, truncated: false }, { event: july, before: [], after: [], truncated: true }], TODAY)!;
    assert.equal(section.title, "Trading before and after each payout (trade results, not payouts)");
    assert.equal(section.rows[0].value, "7 days before: 1 trade, net +$10.00; 7 days after: 2 trades, net -$50.00, 1 not closed");
    assert.equal(section.rows[1].value, "Too many trades around it to count here");
  });

  it("gives no before-and-after rows for a single event, and says when the days after aren't over", () => {
    assert.equal(aroundEventsSection(funded, [{ event: sept, before: [], after: [], truncated: false }], TODAY), null);
    const recent = payout("2026-10-02", 10_000);
    const section = aroundEventsSection(funded, [{ event: recent, before: [], after: [], truncated: false }, { event: sept, before: [], after: [], truncated: false }], TODAY)!;
    assert.equal(section.rows[0].value, "7 days before: no trades; only 4 of 7 days after so far: no trades", "Vertsai counts how many days after have passed");
  });

  it("looks for before-and-after only around money that reached the trader", () => {
    assert.deepEqual(eventsForAround(funded, fundedEntries).map((e) => e.id), [sept.id, july.id]);
    assert.deepEqual(eventsForAround(evaluation, fundedEntries), []);
  });
});

describe("Finance in a conversation that isn't about one account", () => {
  it("keeps each account's Finance under its own account, never combined", () => {
    const sheet = traderWideFinanceSheet(
      [
        { account: funded, records: records(fundedEntries) },
        { account: personal, records: records([withdrawal("2026-10-05", 20_000)]) },
        { account: evaluation, records: records([]) },
      ],
      TODAY,
    );
    assert.deepEqual(sheet.sections.map((s) => s.title), ["Finance: QA Personal (Cash)", "Finance: QA Funded 50K (Funded)"], "most recently active first; no section for an account without Finance");
    assert.ok(!sheet.sections.some((s) => /all accounts|combined|total across/i.test(s.title)));
  });

  it("is bounded, and counts the accounts it leaves out", () => {
    const many = Array.from({ length: FINANCE_ACCOUNTS_MAX + 2 }, (_, i) => ({ account: { ...personal, id: `c${i}`, name: `Personal ${i}` }, records: records([withdrawal("2026-09-01", 1_000)]) }));
    const sheet = traderWideFinanceSheet(many, TODAY);
    assert.equal(sheet.sections.length, FINANCE_ACCOUNTS_MAX);
    assert.deepEqual(sheet.gaps, ["Finance on 2 more accounts isn't shown here."]);
    assert.deepEqual(traderWideFinanceSheet([], TODAY).gaps, ["No Finance records are kept for any of their accounts."]);
  });
});

describe("every amount in the Finance sheet is one Finance produced", () => {
  it("contains no money figure that isn't a Finance output, a recorded amount or a trade result", () => {
    const sheet = scopedFinanceSheet(funded, records(fundedEntries, { allocations: fundedAllocations }), { from: "2026-09-24", to: "2026-09-24", noun: "day" }, [], TODAY);
    const s = payoutSummary(fundedEntries);
    const sum = summarize(fundedEntries);
    const totals = allocationTotals(allocationState(fundedEntries, fundedAllocations).allocated);
    const produced = new Set([
      usd(s.totalMinor), usd(s.pendingMinor), usd(sum.spentMinor), formatPnl(money(sum.netMinor, "USD")),
      ...fundedEntries.map((e) => usd(e.amountMinor)),
      ...fundedAllocations.flatMap((a) => a.lines.map((l) => usd(l.amountMinor))),
      ...totals.categories.map((c) => usd(c.amountMinor)),
    ]);
    const figures = sheet.sections.flatMap((section) => section.rows.flatMap((row) => row.value.match(/[+-]?\$[\d,]+\.\d\d/gu) ?? []));
    assert.ok(figures.length > 5);
    for (const figure of figures) assert.ok(produced.has(figure), `${figure} was not produced by Finance`);
  });
});

describe("what the coach is told about Finance", () => {
  const coach = coachById("female")!;
  const profile: CoachProfile = { coachId: "female", preferredName: "Ama", experience: "few-years", goal: "funded", focus: ["exits"], style: "direct", rhythm: "end-of-day", note: null, completedAt: "2026-10-01T00:00:00.000Z", updatedAt: null };
  const facts: FactSheet = { headline: "SYNA long, Mon 5 Oct, QA Funded 50K", sections: [{ title: "The trade", rows: [{ label: "Net result", value: "+$95.00", source: "computed" }] }], gaps: [] };
  const finance = scopedFinanceSheet(funded, records(fundedEntries, { allocations: fundedAllocations }), null, [], TODAY);
  const scope: room.AccountScope = { kind: "account", basis: "trade", account: { id: "fund1", name: "QA Funded 50K" } };
  const base = { subject: { kind: "trade", tradeId: "t1" } as room.Subject, facts, factsAt: "2026-10-01T00:00:00.000Z", accountScope: scope, financeAt: "2026-10-06T00:00:00.000Z" };

  it("gets Vertsai Finance as its own block, labelled as Finance's and not shown beside the conversation", () => {
    const system = systemInstruction(coach, profile, { ...base, finance }, []);
    assert.match(system, /VERTSAI FINANCE \(computed by Vertsai Finance from their Finance records at 2026-10-06T00:00:00\.000Z, for the one account it names; not shown beside this conversation/);
    assert.match(system, /Finance evidence: complete\./);
    assert.match(system, /- Payouts received, all time: 2 payouts, \$1,900\.00/);
    assert.ok(system.indexOf("VERTSAI FINANCE") > system.indexOf("WHAT VERTSAI SHOWS"), "after the conversation's own evidence");
  });

  it("is told to leave Finance out unless it is relevant, and never to compute or blend it", () => {
    const system = systemInstruction(coach, profile, { ...base, finance }, []);
    for (const rule of FINANCE_RULES) assert.ok(system.includes(`- ${rule}`));
    assert.match(system, /Leave Finance out of your reply unless/);
    assert.match(system, /Never volunteer Finance figures, and never repeat ones they already know/);
    assert.match(system, /never work out a total, balance, remaining amount or percentage/);
    assert.match(system, /Neither is trading P&L/);
    assert.match(system, /Never combine or compare Finance across accounts/);
    assert.match(system, /never call one or two events a pattern/);
    assert.match(system, /Never say or imply that a payout or withdrawal led to a particular trade, entry, decision or result/);
    assert.match(system, /The first time you use it in this conversation, say it comes from Vertsai Finance; after that, don't repeat where it comes from\./);
    assert.match(system, /give both sides, the days before and the days after, never only the side that fits/);
    assert.match(system, /Weigh all of them, not just the ones that fit: if some events don't show what the trader feels, say so\./);
  });

  it("keeps account awareness exactly as it was", () => {
    const system = systemInstruction(coach, profile, { ...base, finance }, []);
    assert.match(system, /ACCOUNT: this conversation is about one account, "QA Funded 50K"\./);
  });

  it("adds nothing to a conversation from before Finance awareness", () => {
    assert.equal(systemInstruction(coach, profile, { ...base, finance: null }, []), systemInstruction(coach, profile, base, []));
    assert.doesNotMatch(systemInstruction(coach, profile, base, []), /VERTSAI FINANCE/);
  });

  it("is bounded: a long Finance sheet is cut whole rows at a time and marked partial, and the prompt still fits", () => {
    const long: FactSheet = { headline: "Vertsai Finance", sections: [{ title: "Finance: QA Funded 50K (Funded)", rows: Array.from({ length: 40 }, (_, i) => ({ label: `Row ${i}`, value: "x".repeat(200), source: "computed" as const })) }], gaps: [] };
    const system = systemInstruction(coach, profile, { ...base, finance: long }, []);
    assert.match(system, /Finance evidence: PARTIAL/);
    assert.match(system, /more rows are not shown to you/);
    const built = buildCoachPrompt(coach, profile, { ...base, finance: long, messages: [{ id: "m", role: "trader", origin: "trader", text: "How did my payout go?", at: TODAY }] }, []);
    assert.ok(built.ok && built.prompt.system.length < CONTEXT_BUDGET.total);
  });

  it("treats Finance's figures as given, so quoting them is not flagged as derived", () => {
    const system = systemInstruction(coach, profile, { ...base, finance }, []);
    assert.deepEqual(figuresNotInEvidence("Vertsai Finance shows your latest payout was $1,000.00.", [system]), []);
    assert.deepEqual(figuresNotInEvidence("So you have $1,450.00 left.", [system]), ["1450.00"], "a figure the model worked out is still caught");
  });
});

describe("asking which account, when Vertsai can't tell", () => {
  const coach = coachById("female")!;
  const profile = { coachId: "female", preferredName: "Ama", experience: "few-years", goal: "funded", focus: ["exits"], style: "direct", rhythm: "end-of-day", note: null, completedAt: "2026-10-01T00:00:00.000Z", updatedAt: null } as CoachProfile;
  const msg = (id: string, role: "trader" | "coach", text: string) => ({ id, role, origin: role === "trader" ? "trader" : "model", text, at: TODAY }) as room.CoachMessage;
  const wide: room.AccountScope = { kind: "trader-wide", accounts: [{ id: "fund1", name: "QA Funded 50K" }, { id: "cash1", name: "QA Personal" }], total: 2 };
  const convo = (messages: room.CoachMessage[], financeAsk: string | null) => ({ subject: { kind: "open" } as room.Subject, facts: null, factsAt: null, accountScope: wide, finance: null, financeAt: null, financeAsk, messages });

  it("tells the coach to ask, with no Finance at all, only for the message it was decided for", () => {
    const asking = buildCoachPrompt(coach, profile, convo([msg("m1", "trader", "How much was my last payout?")], "m1"), []);
    assert.ok(asking.ok);
    assert.ok(asking.prompt.system.includes(FINANCE_ACCOUNT_ASK));
    assert.doesNotMatch(asking.prompt.system, /VERTSAI FINANCE|\$\d/u, "no Finance figures of any account");
    const answered = buildCoachPrompt(coach, profile, convo([msg("m1", "trader", "How much was my last payout?"), msg("c1", "coach", "Which account?"), msg("m2", "trader", "QA Funded 50K")], "m1"), []);
    assert.ok(answered.ok && !answered.prompt.system.includes(FINANCE_ACCOUNT_ASK), "an answered question is never asked again");
  });
});

/*
 * The server half: lib/firestore/coach-finance financeForReply, with stand-in repositories.
 * Finance is read only when the trader's words make it relevant, for one account, beneath the
 * trader's own uid, and never again once the conversation holds it.
 */
const tradingAccount = (a: FinanceAccount, status: "active" | "archived" = "active") => ({ ...a, timezone: "America/New_York", status }) as unknown as import("../lib/trading/accounts.ts").TradingAccount;

function replyFinance(financeByAccount: Record<string, AccountFinanceRecords>, options: { fail?: boolean; accounts?: ReturnType<typeof tradingAccount>[] } = {}) {
  const reads: string[] = [];
  const writes: { id: string; update: Record<string, unknown> }[] = [];
  const accounts = options.accounts ?? [tradingAccount(funded), tradingAccount(personal), tradingAccount(evaluation)];
  const modules: Record<string, unknown> = {
    "server-only": {},
    "@/lib/firestore/accounts": { listAccounts: async (uid: string) => (reads.push(`accounts:${uid}`), uid === "owner" ? accounts : []) },
    "@/lib/firestore/coach-conversations": { setConversationFinance: async (_uid: string, id: string, update: Record<string, unknown>) => void writes.push({ id, update }) },
    "@/lib/firestore/finance": {
      readAccountFinance: async (uid: string, accountId: string) => {
        reads.push(`finance:${uid}:${accountId}`);
        if (options.fail) throw new Error("boom");
        return financeByAccount[accountId] ?? records([]);
      },
    },
    "@/lib/firestore/trades": {
      getTrade: async (_uid: string, id: string) => (reads.push(`trade:${id}`), { id, tradingDay: "2026-09-24" }),
      listTrades: async (uid: string, query: { accountId: string; fromTradingDay: string; toTradingDay: string }) => (reads.push(`trades:${uid}:${query.accountId}:${query.fromTradingDay}..${query.toTradingDay}`), []),
    },
    "@/lib/coach-finance": coachFinance,
    "@/lib/coach-finance-intent": intent,
    "@/lib/coach-room": room,
    "@/lib/trading/finance-period": financePeriod,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/coach-finance.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, { exports, require: (name: string) => (assert.ok(name in modules, `unexpected import ${name}`), modules[name]), Date, Error, Map, Set, Promise, console: { error: () => {}, info: () => {} } });
  return { finance: exports as typeof import("../lib/firestore/coach-finance.ts"), reads, writes };
}

let m = 0;
const said = (text: string, role: "trader" | "coach" = "trader") => ({ id: `msg${++m}`, role, origin: role === "trader" ? "trader" : "model", text, at: TODAY }) as room.CoachMessage;
function conversation(over: Partial<room.Conversation> & Pick<room.Conversation, "messages">): room.Conversation {
  return {
    id: "c1", coachId: "female", subject: { kind: "open" }, title: "T", facts: null, factsAt: null,
    accountScope: { kind: "trader-wide", accounts: [{ id: "fund1", name: "QA Funded 50K" }, { id: "cash1", name: "QA Personal" }, { id: "eval1", name: "MAX50" }], total: 3 },
    finance: null, financeAccountId: null, financeAt: null, financeAsk: null, memory: [], memoryAsk: null, replyAttempt: null, pinnedAt: null, createdAt: TODAY, updatedAt: TODAY,
    ...over,
  };
}
const fundedFinance = { fund1: records(fundedEntries, { allocations: fundedAllocations }), cash1: records([withdrawal("2026-10-01", 20_000)]) };

describe("Finance for a reply, read only when needed", () => {
  it("reads nothing when the trader's words have nothing to do with Finance", async () => {
    const { finance, reads, writes } = replyFinance(fundedFinance);
    const c = conversation({ messages: [said("I rushed my entry and broke my plan.")] });
    assert.equal(await finance.financeForReply("owner", c), c);
    assert.deepEqual([reads, writes], [[], []]);
  });

  it("asks which account when Vertsai can't tell, reading account names only and no Finance", async () => {
    const { finance, reads, writes } = replyFinance(fundedFinance);
    const ask = said("How much was my last payout?");
    const next = await finance.financeForReply("owner", conversation({ messages: [ask] }));
    assert.equal(next.financeAsk, ask.id);
    assert.equal(next.finance, null);
    assert.deepEqual(reads, ["accounts:owner"], "no account's Finance was read");
    assert.equal(JSON.stringify(writes.map((w) => w.update)), JSON.stringify([{ financeAsk: ask.id }]));
  });

  it("after the trader answers, reads that one account's Finance only", async () => {
    const { finance, reads, writes } = replyFinance(fundedFinance);
    const ask = said("How much was my last payout?");
    const next = await finance.financeForReply("owner", conversation({ messages: [ask, said("Which account?", "coach"), said("The QA Funded 50K one")], financeAsk: ask.id }));
    assert.equal(next.financeAccountId, "fund1");
    assert.equal(next.financeAsk, null);
    assert.equal(next.finance!.sections[0].title, "Finance: QA Funded 50K (Funded)");
    assert.ok(reads.every((r) => !r.includes("cash1") && !r.includes("eval1")), `only fund1 was read: ${reads.join(", ")}`);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].update.financeAccountId, "fund1");
  });

  it("doesn't ask when the trader names the account, by name or as their only one of a kind", async () => {
    const byName = replyFinance(fundedFinance);
    assert.equal((await byName.finance.financeForReply("owner", conversation({ messages: [said("Did I allocate my QA Personal withdrawal?")] }))).financeAccountId, "cash1");
    const byKind = replyFinance(fundedFinance);
    assert.equal((await byKind.finance.financeForReply("owner", conversation({ messages: [said("How are payouts going on my funded account?")] }))).financeAccountId, "fund1");
  });

  it("doesn't ask in a conversation about one account, and places Finance around its dates", async () => {
    const { finance, reads } = replyFinance(fundedFinance);
    const next = await finance.financeForReply("owner", conversation({ subject: { kind: "trade", tradeId: "t9" }, accountScope: { kind: "account", basis: "trade", account: { id: "fund1", name: "QA Funded 50K" } }, messages: [said("I sized up right after my payout.")] }));
    assert.equal(next.financeAccountId, "fund1");
    assert.equal(next.financeAsk, null);
    assert.ok(next.finance!.sections.some((s) => s.title === "Finance around this trade"));
    assert.ok(reads.includes("trade:t9") && reads.includes("finance:owner:fund1"));
  });

  it("never reads Finance again for the account the conversation already holds", async () => {
    const { finance, reads, writes } = replyFinance(fundedFinance);
    const held = conversation({ finance: { headline: "Vertsai Finance", sections: [], gaps: [] }, financeAccountId: "fund1", financeAt: TODAY, messages: [said("payout on QA Funded 50K?"), said("ok", "coach"), said("And how was that payout allocated?")] });
    assert.equal(await finance.financeForReply("owner", held), held);
    assert.ok(!reads.some((r) => r.startsWith("finance:")), "no Finance read on a repeated question");
    assert.deepEqual(writes, []);
  });

  it("replaces, never adds to, the Finance when the trader moves to another account", async () => {
    const { finance } = replyFinance(fundedFinance);
    const held = conversation({ finance: { headline: "Vertsai Finance", sections: [{ title: "Finance: QA Funded 50K (Funded)", rows: [] }], gaps: [] }, financeAccountId: "fund1", financeAt: TODAY, messages: [said("What about withdrawals on QA Personal?")] });
    const next = await finance.financeForReply("owner", held);
    assert.equal(next.financeAccountId, "cash1");
    assert.deepEqual(next.finance!.sections.map((s) => s.title).filter((t) => t.startsWith("Finance:")), ["Finance: QA Personal (Cash)"]);
  });

  it("only resolves among the conversation's own accounts, beneath the trader's uid", async () => {
    const { finance, reads } = replyFinance(fundedFinance);
    const next = await finance.financeForReply("intruder", conversation({ messages: [said("How was my QA Funded 50K payout?")] }));
    assert.equal(next.finance, null);
    assert.ok(!reads.some((r) => r.startsWith("finance:")));
  });

  it("never lets unreadable Finance pass for no payouts, and doesn't store the failure", async () => {
    const { finance, writes } = replyFinance(fundedFinance, { fail: true });
    const next = await finance.financeForReply("owner", conversation({ messages: [said("How much was my last QA Funded 50K payout?")] }));
    assert.match(next.finance!.gaps[0], /couldn't read Finance for this account just now/);
    assert.deepEqual(writes, [], "the next question tries again");
  });

  it("leaves a conversation from before account scopes exactly as it was", async () => {
    const { finance, reads } = replyFinance(fundedFinance);
    const legacy = conversation({ accountScope: null, messages: [said("How much was my last payout?")] });
    assert.equal(await finance.financeForReply("owner", legacy), legacy);
    assert.deepEqual(reads, []);
  });
});
