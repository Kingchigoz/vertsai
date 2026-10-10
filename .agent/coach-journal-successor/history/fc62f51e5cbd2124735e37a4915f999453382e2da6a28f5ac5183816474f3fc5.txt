import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import { coachById, type CoachProfile } from "../lib/coach.ts";
import { CONTEXT_BUDGET, MEMORY_ACCOUNT_ASK, MEMORY_RULES, buildCoachPrompt, figuresNotInEvidence } from "../lib/coach-ai.ts";
import type { FactTrade } from "../lib/coach-facts.ts";
import * as financeIntent from "../lib/coach-finance-intent.ts";
import * as memory from "../lib/coach-memory.ts";
import { MEMORY_TRADES_MAX, lossStreaks, memorySheet, type MemoryInputs, type SpanRead } from "../lib/coach-memory.ts";
import * as intent from "../lib/coach-memory-intent.ts";
import type { MemoryRequest, Period } from "../lib/coach-memory-intent.ts";
import { runCoachReply, type ReplyDeps } from "../lib/coach-reply.ts";
import * as room from "../lib/coach-room.ts";
import {digest} from "../lib/trading/import/event-identity.ts";
import type { FactSheet } from "../lib/coach-room.ts";
import * as financePeriod from "../lib/trading/finance-period.ts";
import type { TradeReview } from "../lib/trading/review.ts";

/*
 * Trading memory: history Vertsai retrieves when the trader asks for it. Every figure is computed
 * here from one account's own trades; the coach is handed the result, bounded and labelled, and
 * never a raw history to search.
 */

const TODAY = "2026-10-06";
const account = { id: "qa", name: "QA Coach", capitalKind: "cash", currency: "USD", timezone: "America/New_York" } as const;

let n = 0;
/** A closed trade on `day` at `time` (New York), closing `minutes` later, for `cents`. */
function trade(day: string, time: string, cents: number, over: Partial<FactTrade> = {}): FactTrade {
  const opened = new Date(`${day}T${time}:00-04:00`);
  return {
    id: `t${++n}`, accountId: "qa", symbol: "SYNA", direction: "long", status: "closed", quantity: "100", avgEntry: "10", avgExit: "11",
    openedAt: opened.toISOString(), closedAt: new Date(opened.getTime() + 5 * 60_000).toISOString(), tradingDay: day,
    netPnlMinor: cents, feesTotalMinor: 0, currency: "USD", market: "stocks", instrument: { kind: "stock" }, setup: null,
    ...over,
  } as unknown as FactTrade;
}
const p = (from: string, to: string, label = "last week", unit: Period["unit"] = "week", ongoing = false): Period => ({ from, to, unit, label, ongoing });
const full = (trades: FactTrade[]): SpanRead => ({ trades, complete: true, total: trades.length });
const inputs = (request: MemoryRequest, reads: SpanRead[], over: Partial<MemoryInputs> = {}): MemoryInputs => ({
  account, request, reads, reviews: new Map(), reviewsRead: true, setupNames: new Map(), ...over,
});
const rows = (sheet: FactSheet, title: string | RegExp) => {
  const section = sheet.sections.find((s) => (typeof title === "string" ? s.title === title : title.test(s.title)));
  assert.ok(section, `section ${title} in ${sheet.sections.map((s) => s.title).join(" | ")}`);
  return Object.fromEntries(section.rows.map((r) => [r.label, r.value]));
};
const noFilter = { symbol: null, setup: null };

describe("a period, computed by Vertsai", () => {
  const week = [trade("2026-09-28", "09:40", 12000), trade("2026-09-28", "10:00", -5000), trade("2026-09-29", "09:45", -2500), trade("2026-09-30", "09:41", 4000, { symbol: "SYNB" })];

  it("states what was examined and the totals, with the dates resolved", () => {
    const sheet = memorySheet(inputs({ analysis: "summary", period: p("2026-09-28", "2026-10-04"), ...noFilter }, [full(week)]));
    assert.equal(sheet.headline, "Trading history: QA Coach, last week");
    assert.match(rows(sheet, "What Vertsai looked at").Dates, /last week \(Mon 28 Sep to Sun 4 Oct\)/);
    const result = rows(sheet, "Result");
    assert.equal(result["Net result"], "+$85.00");
    assert.equal(result["Closed trades"], "4 (2 won, 2 lost)");
    assert.equal(result["Win rate"], "50% (2 won of 4 that won or lost)");
    assert.equal(result["Days that ended green"], "2 of 3");
    assert.equal(rows(sheet, "By instrument").SYNA, "3 trades, 1 won, 2 lost, +$45.00");
    assert.ok(sheet.sections.every((s) => s.rows.every((r) => r.source === "computed" || r.source === "record")));
  });

  it("filters to the instrument or setup asked about, and says when there is nothing", () => {
    const syna = memorySheet(inputs({ analysis: "summary", period: p("2026-09-28", "2026-10-04"), symbol: "SYNB", setup: null }, [full(week)]));
    assert.equal(rows(syna, "Result").Trades, "1 trade");
    const none = memorySheet(inputs({ analysis: "summary", period: p("2026-09-01", "2026-09-07"), ...noFilter }, [full([])]));
    assert.match(none.gaps[0], /No trades are recorded on QA Coach for last week/);
    assert.equal(none.sections.length, 1, "no totals for nothing");
  });

  it("never presents a partial read as complete", () => {
    const sheet = memorySheet(inputs({ analysis: "summary", period: p("2026-01-01", "2026-09-30", "since January", "range"), ...noFilter }, [{ trades: week, complete: false, total: 812 }]));
    assert.match(sheet.gaps.join(" "), /has 812 trades; Vertsai read only the latest 400, from Mon 28 Sep to Wed 30 Sep/);
  });

  it("says when review answers weren't read, rather than counting none", () => {
    const sheet = memorySheet(inputs({ analysis: "summary", period: p("2026-09-28", "2026-10-04"), ...noFilter }, [full(week)], { reviewsRead: false }));
    assert.match(sheet.gaps.join(" "), /review answers aren't included/);
    assert.ok(!sheet.sections.some((s) => s.title === "Their reviews"));
  });

  it("splits by the trader's own plan answers when reviews were read", () => {
    const review = { tradeId: week[0].id, adherence: "yes", execution: "clean", factors: [] } as unknown as TradeReview;
    const sheet = memorySheet(inputs({ analysis: "summary", period: p("2026-09-28", "2026-10-04"), ...noFilter }, [full(week)], { reviews: new Map([[week[0].id, review]]) }));
    assert.equal(rows(sheet, "Result by their plan answers")['Answered "Yes"'], "1 trade, +$120.00");
  });
});

describe("a comparison, with the changes worked out by Vertsai", () => {
  it("gives both periods and the differences, and flags the one still in progress", () => {
    const thisWeek = [trade("2026-10-05", "09:40", -8000), trade("2026-10-05", "09:55", 3000)];
    const lastWeek = [trade("2026-09-28", "09:40", 12000), trade("2026-09-29", "09:40", -2000), trade("2026-09-30", "09:40", 1000)];
    const sheet = memorySheet(
      inputs({ analysis: "compare", periods: [p("2026-10-05", "2026-10-06", "this week", "week", true), p("2026-09-28", "2026-10-04")], ...noFilter }, [full(thisWeek), full(lastWeek)]),
    );
    const change = rows(sheet, /^Change/);
    assert.equal(change.Trades, "2 against 3 (-1)");
    assert.equal(change["Net result"], "-$50.00 against +$110.00, a difference of -$160.00");
    assert.equal(change["Win rate"], "50% against 67% (-17 points)");
    assert.match(sheet.gaps.join(" "), /This week is still in progress: it covers Mon 5 Oct to Tue 6 Oct so far/);
  });
});

describe("what followed a losing streak, found by Vertsai", () => {
  const day = [
    trade("2026-09-24", "09:30", -100), trade("2026-09-24", "09:40", -100), trade("2026-09-24", "09:50", -100), // 3 in a row
    trade("2026-09-24", "10:00", -100), trade("2026-09-24", "10:10", -100), // the same run goes on: still one occurrence
    trade("2026-09-24", "10:20", 500),
    trade("2026-09-25", "09:30", -100), trade("2026-09-25", "09:40", 0), trade("2026-09-25", "09:50", -100), trade("2026-09-25", "10:00", -100), // a flat trade breaks the run
    trade("2026-09-28", "09:30", -100), trade("2026-09-28", "09:40", -100), trade("2026-09-28", "09:50", -100), // a new day starts a new run, and ends after it
    trade("2026-09-29", "09:30", 300),
  ];

  it("by default counts consecutive losses across trading days: two on one day and one the next are three", () => {
    const found = lossStreaks([trade("2026-10-05", "15:00", -100), trade("2026-10-05", "15:30", -100), trade("2026-10-06", "09:40", -100), trade("2026-10-06", "10:00", 200)], 3);
    assert.equal(found.length, 1);
    assert.deepEqual(found[0].streak.map((t) => t.tradingDay), ["2026-10-05", "2026-10-05", "2026-10-06"]);
    assert.equal(found[0].next!.netPnlMinor, 200);
  });

  it("counts three losses within one day, in both definitions", () => {
    const oneDay = [trade("2026-10-05", "09:30", -100), trade("2026-10-05", "09:40", -100), trade("2026-10-05", "09:50", -100)];
    assert.equal(lossStreaks(oneDay, 3).length, 1);
    assert.equal(lossStreaks(oneDay, 3, true).length, 1);
  });

  it("ends a run on any closed trade that didn't lose: a win or a flat trade", () => {
    assert.equal(lossStreaks([trade("2026-10-05", "09:30", -100), trade("2026-10-05", "09:40", -100), trade("2026-10-05", "09:45", 50), trade("2026-10-05", "09:50", -100)], 3).length, 0, "a win breaks it");
    assert.equal(lossStreaks([trade("2026-10-05", "09:30", -100), trade("2026-10-05", "09:40", 0), trade("2026-10-05", "09:50", -100), trade("2026-10-05", "10:00", -100)], 3).length, 0, "a flat trade breaks it");
    assert.equal(lossStreaks([trade("2026-10-05", "09:30", -100), trade("2026-10-05", "09:40", -100), trade("2026-10-05", "09:45", -100, { status: "open", closedAt: null } as Partial<FactTrade>), trade("2026-10-05", "09:50", -100)], 3).length, 1, "an open trade has no result and is left out");
  });

  it("across days unless asked for one day: the same history counted both ways", () => {
    const across = lossStreaks(day, 3);
    assert.equal(across.length, 2);
    assert.deepEqual([across[1].streak[0].tradingDay, across[1].streak.at(-1)!.tradingDay], ["2026-09-25", "2026-09-28"], "Friday's two losses and Monday's first are three");
    const sheet = memorySheet(inputs({ analysis: "after-losses", streak: 3, sameDay: false, period: p("2026-09-01", "2026-09-30", "September", "month"), ...noFilter }, [full(day)]));
    assert.equal(rows(sheet, "After 3 losing trades in a row")["Ran across more than one trading day"], "1 of 2 times");
    assert.match(rows(sheet, "What Vertsai looked at")["What counts"], /including across trading days/);
    assert.match(Object.values(rows(sheet, /newest first/)).join(" "), /\(Fri 25 Sep\).*\(Mon 28 Sep\)/, "a run that crossed days carries each loss's day");
    assert.match(Object.values(rows(sheet, /newest first/)).join(" "), /-\$3\.00 together across two or more days/, "Vertsai totals each run itself");
  });

  it("within one day when asked for that", () => {
    const found = lossStreaks(day, 3, true);
    assert.equal(found.length, 2);
    assert.equal(found[0].next!.netPnlMinor, -100, "the 4th loss is what came next");
    assert.equal(found[0].sameDay.length, 3);
    assert.equal(found[1].sameDay.length, 0, "stopped for the day");
    assert.equal(found[1].next!.tradingDay, "2026-09-29");
  });

  it("counts what happened next, against all trades, and never claims a pattern from two", () => {
    const sheet = memorySheet(inputs({ analysis: "after-losses", streak: 3, sameDay: true, period: p("2026-09-01", "2026-09-30", "September", "month"), ...noFilter }, [full(day)]));
    const after = rows(sheet, "After 3 losing trades in a row in one day");
    assert.equal(after["Times it happened"], "2");
    assert.equal(after["The next closed trade"], "1 won, 1 lost");
    assert.equal(after["Stopped trading for the day after it"], "1 of 2 times");
    assert.equal(after["Kept trading the same day"], "1 of 2 times: 3 more trades, 1 won, 2 lost, +$3.00 in all");
    assert.match(after["For comparison, all closed trades in this window"], /14 \(2 won, 11 lost, a 15% win rate\)/);
    assert.match(sheet.gaps.join(" "), /only 2 times in this window: too few to call it a pattern/);
    assert.match(rows(sheet, "What Vertsai looked at")["What counts"], /never carries over to the next day/);
  });

  it("says plainly when it never happened", () => {
    const sheet = memorySheet(inputs({ analysis: "after-losses", streak: 3, sameDay: true, period: p("2026-09-01", "2026-09-30"), ...noFilter }, [full([trade("2026-09-24", "09:30", 500)])]));
    assert.match(sheet.gaps[0], /3 losing trades in a row in one day didn't happen on QA Coach/);
  });
});

describe("by weekday and the latest trades", () => {
  it("uses Vertsai's weekday definition and warns when it rests on few days", () => {
    const sheet = memorySheet(inputs({ analysis: "weekday", period: p("2026-09-01", "2026-09-30"), ...noFilter }, [full([trade("2026-09-28", "09:30", -400), trade("2026-09-21", "09:30", 100), trade("2026-09-22", "09:30", 300)])]));
    const byDay = rows(sheet, "By day of the week");
    assert.equal(byDay.Mondays, "2 days traded, 2 trades (1 won, 1 lost, 50% win rate), -$3.00");
    assert.equal(byDay.Tuesdays, "1 day traded, 1 trade (1 won, 0 lost, 100% win rate), +$3.00");
    assert.match(sheet.gaps.join(" "), /each weekday rests on very few days/);
  });

  it("lists the latest trades newest first, and says when there are fewer than asked", () => {
    const trades = [trade("2026-09-24", "09:30", 100, { symbol: "NVDA" }), trade("2026-09-28", "09:30", -200, { symbol: "NVDA" }), trade("2026-09-28", "10:30", 50, { symbol: "NVDA" })];
    const sheet = memorySheet(inputs({ analysis: "last-trades", count: 10, symbol: "NVDA", setup: null }, [full(trades)]));
    assert.deepEqual(Object.keys(rows(sheet, "Newest first")), ["Mon 28 Sep 10:30", "Mon 28 Sep 09:30", "Thu 24 Sep 09:30"]);
    assert.match(sheet.gaps[0], /Only 3 NVDA trades are recorded on QA Coach, fewer than the 10 asked about/);
    const none = memorySheet(inputs({ analysis: "last-trades", count: 10, symbol: "XYZ", setup: null }, [full([])]));
    assert.match(none.gaps[0], /No XYZ trades are recorded on QA Coach/);
  });

  it("stays inside the stored-sheet limits, so it is read back whole", () => {
    const many = Array.from({ length: 120 }, (_, i) => trade(room.addDays("2026-06-01", i), "09:30", i % 3 ? -100 : 250, { symbol: `S${i % 9}` }));
    for (const request of [
      { analysis: "summary", period: p("2026-06-01", "2026-09-30", "since June", "range"), ...noFilter },
      { analysis: "after-losses", streak: 2, sameDay: false, period: p("2026-06-01", "2026-09-30", "since June", "range"), ...noFilter },
      { analysis: "weekday", period: p("2026-06-01", "2026-09-30", "since June", "range"), ...noFilter },
    ] as MemoryRequest[]) {
      const sheet = memorySheet(inputs(request, [full(many)], { reviewsRead: false }));
      assert.equal(room.readFactSheet(JSON.parse(JSON.stringify(sheet)))!.omitted, undefined, request.analysis);
    }
  });
});

/* ─────────────────────────────────────────────────── the prompt ───── */

const profile: CoachProfile = { coachId: "female", preferredName: "Sam", experience: null, goal: null, focus: [], style: "analytical", cadence: null, note: null, completedAt: TODAY } as unknown as CoachProfile;
const said = (id: string, text: string, role: "trader" | "coach" = "trader") => ({ id, role, origin: role === "trader" ? "trader" : "model", text, at: `${TODAY}T12:00:00.000Z` }) as room.CoachMessage;

function conversation(over: Partial<room.Conversation> = {}): room.Conversation {
  return {
    id: "c1", coachId: "female", subject: { kind: "open" }, title: "T", facts: null, factsAt: null,
    accountScope: { kind: "trader-wide", accounts: [{ id: "qa", name: "QA Coach" }, { id: "max", name: "MAX50" }], total: 2 },
    finance: null, financeAccountId: null, financeAt: null, financeAsk: null, memory: [], memoryAsk: null,
    messages: [said("m1", "How did I trade last week?")], replyAttempt: null, pinnedAt: null, createdAt: TODAY, updatedAt: TODAY,
    ...over,
  };
}
const entry = (sheet: FactSheet, accountId = "qa", key = "k1"): room.MemoryEntry => ({ key, accountId, at: `${TODAY}T12:00:00.000Z`, open: false, sheet });

describe("what the coach is given", () => {
  const sheet = memorySheet(inputs({ analysis: "summary", period: p("2026-09-28", "2026-10-04"), ...noFilter }, [full([trade("2026-09-28", "09:40", 12000)])]));

  it("is only the most recently used history, with its rules, inside the budget", () => {
    const other = { ...sheet, headline: "Trading history: QA Coach, an older question" };
    const built = buildCoachPrompt(coachById("female")!, profile, conversation({ memory: [entry(sheet), entry(other, "qa", "k0")] }), []);
    assert.ok(built.ok);
    assert.match(built.prompt.system, /VERTSAI TRADING HISTORY/);
    assert.match(built.prompt.system, /History evidence: complete/);
    assert.ok(built.prompt.system.includes(sheet.headline));
    assert.ok(!built.prompt.system.includes(other.headline), "one history at a time");
    for (const rule of MEMORY_RULES) assert.ok(built.prompt.system.includes(rule));
    assert.ok(built.prompt.system.length < CONTEXT_BUDGET.total);
  });

  it("asks which account only for the message it was decided for", () => {
    const asking = buildCoachPrompt(coachById("female")!, profile, conversation({ memoryAsk: { request: "m1", on: "m1", options: [], two: false } }), []);
    assert.ok(asking.ok && asking.prompt.system.includes(MEMORY_ACCOUNT_ASK));
    const later = buildCoachPrompt(coachById("female")!, profile, conversation({ memoryAsk: { request: "m1", on: "m1", options: [], two: false }, messages: [said("m1", "last week?"), said("m2", "Which account?", "coach"), said("m3", "never mind")] }), []);
    assert.ok(later.ok && !later.prompt.system.includes(MEMORY_ACCOUNT_ASK));
  });

  it("says when the history is for another account than the conversation's, and lets the coach use it", () => {
    const scoped = conversation({ accountScope: { kind: "account", basis: "day", account: { id: "qa", name: "QA Coach" } }, memory: [entry(sheet, "max")] });
    const built = buildCoachPrompt(coachById("female")!, profile, scoped, []);
    assert.ok(built.ok && /different account than the one this conversation is about/.test(built.prompt.system));
  });

  it("lets every figure the history gives be quoted, and catches one it doesn't", () => {
    const built = buildCoachPrompt(coachById("female")!, profile, conversation({ memory: [entry(sheet)] }), []);
    assert.ok(built.ok);
    assert.deepEqual(figuresNotInEvidence("You made +$120.00 that Monday.", [built.prompt.system]), []);
    assert.deepEqual(figuresNotInEvidence("That's $240 over two weeks.", [built.prompt.system]), ["240"]);
  });

  it("is unchanged for a conversation that never asked for history", () => {
    const built = buildCoachPrompt(coachById("female")!, profile, conversation(), []);
    assert.ok(built.ok && !/TRADING HISTORY/.test(built.prompt.system));
  });
});

describe("a stored conversation's history, read back", () => {
  const base = { coachId: "female", subject: { kind: "open" }, title: "t", messages: [], createdAt: `${TODAY}T00:00:00.000Z`, updatedAt: `${TODAY}T00:00:00.000Z` };
  it("drops an entry without its account, key or sheet, and keeps at most MEMORY_KEPT", () => {
    const good = { key: "k", accountId: "qa", at: `${TODAY}T00:00:00.000Z`, open: false, sheet: { headline: "h", sections: [], gaps: [] } };
    const read = room.readConversation("c1", { ...base, memory: [good, { ...good, accountId: "../x" }, { ...good, sheet: null }, good, good, good] })!;
    assert.equal(read.memory.length, room.MEMORY_KEPT, "a malformed entry is dropped without costing a good one its place");
    assert.deepEqual(room.readConversation("c1", base)!.memory, [], "older conversations have none");
    assert.equal(room.readConversation("c1", { ...base, memoryAsk: "m1" })!.memoryAsk, null);
  });
});

/* ──────────────────────────────────────────── the server half ───── */

const ownTrades: FactTrade[] = [
  trade("2026-09-28", "09:40", -8000), trade("2026-09-28", "09:56", -9500), trade("2026-09-28", "10:08", -6000), trade("2026-09-28", "10:20", 5000),
  trade("2026-10-02", "09:43", -7000, { symbol: "SYNB" }), trade("2026-10-05", "09:40", 3000),
];

const maxTrades: FactTrade[] = [trade("2026-09-10", "09:40", 65460, { accountId: "max", symbol: "GRML" }), trade("2026-09-11", "09:40", -20000, { accountId: "max", symbol: "GRML" })];
const fundedTrades: FactTrade[] = [trade("2026-09-15", "09:40", 99900, { accountId: "f100", symbol: "ES" })];

interface TradesQuery { accountId: string; symbols?: string[]; setupId?: string; fromTradingDay?: string; toTradingDay?: string; limit?: number }

function harness(options: { fail?: boolean; tradesFor?: (q: TradesQuery) => FactTrade[] } = {}) {
  const reads: string[] = [];
  const writes: { id: string; update: Record<string, unknown> }[] = [];
  let currentConversation: room.Conversation | null = null;
  const accounts = [
    { id: "qa", name: "QA Coach", capitalKind: "cash", currency: "USD", timezone: "America/New_York", status: "active" },
    { id: "max", name: "MAX50", capitalKind: "evaluation", currency: "USD", timezone: "America/New_York", status: "active" },
    { id: "f100", name: "Funded 100K", capitalKind: "funded", currency: "USD", timezone: "America/New_York", status: "active" },
  ];
  const count = (uid: string, filters: string[]) => ({
    where: (field: string, op: string, value: unknown) => count(uid, [...filters, `${field}${op}${JSON.stringify(value)}`]),
    count: () => ({ get: async () => (reads.push(`count:${uid}:${filters.join(",")}`), { data: () => ({ count: filters.some((f) => f.includes("SYNA")) ? 5 : 0 }) }) }),
  });
  const modules: Record<string, unknown> = {
    "server-only": {},
    "@/lib/firestore/admin": { getAdminDb: () => ({
      collection: () => ({ doc: (uid: string) => ({ collection: (name:string) => name==="trades"?count(uid,[]):({doc:(id:string)=>({uid,name,id})}) }) }),
      runTransaction: async (work:(tx:unknown)=>Promise<unknown>)=>work({get:async(ref:{uid:string;name:string;id:string})=>ref.name==="coachConversations"?({id:ref.id,exists:ref.uid==="owner"&&currentConversation?.id===ref.id,data:()=>currentConversation?{...currentConversation,version:1}:undefined}):({id:ref.id,exists:ref.uid==="owner"&&accounts.some(a=>a.id===ref.id),data:()=>ref.uid==="owner"&&accounts.some(a=>a.id===ref.id)?{}:undefined}),update:(ref:{id:string},update:Record<string,unknown>)=>{writes.push({id:ref.id,update});}}),
    }) },
    "@/lib/firestore/import-financial-groups":{readFinancialGroups:async(_uid:string,rows:readonly FactTrade[])=>{assert.ok(rows.every(t=>!t.financial?.groupRef),"legacy fixture has no combined results");return{status:"available",groups:new Map()};},readFinancialMutationToken:async(uid:string,id:string)=>{if(uid!=="owner"||!accounts.some(a=>a.id===id))throw new Error("Missing owned account");return null;}},
    "@/lib/trading/import/event-identity":{digest},
    "@/lib/firestore/accounts": { listAccounts: async (uid: string) => (reads.push(`accounts:${uid}`), uid === "owner" ? accounts : []) },
    "@/lib/firestore/coach-conversations": { setConversationMemory: async (_uid: string, id: string, update: Record<string, unknown>) => void writes.push({ id, update }) },
    "@/lib/firestore/reviews": { getReview: async (uid: string, id: string) => (reads.push(`review:${uid}:${id}`), null) },
    "@/lib/firestore/setups": { listSetups: async (uid: string) => (reads.push(`setups:${uid}`), [{ id: "s1", name: "QA Opening Range (synthetic QA)" }]) },
    "@/lib/firestore/trades": {
      listTrades: async (uid: string, q: TradesQuery) => {
        reads.push(`trades:${uid}:${q.accountId}:${q.fromTradingDay ?? ""}..${q.toTradingDay ?? ""}:${q.symbols?.[0] ?? ""}:limit ${q.limit}`);
        if (options.fail) throw new Error("boom");
        const byAccount: Record<string, FactTrade[]> = { qa: ownTrades, max: maxTrades, f100: fundedTrades };
        const own = uid === "owner" ? (q.accountId === "qa" && options.tradesFor ? options.tradesFor(q) : (byAccount[q.accountId] ?? [])) : [];
        return own
          .filter((t) => (!q.fromTradingDay || t.tradingDay >= q.fromTradingDay) && (!q.toTradingDay || t.tradingDay <= q.toTradingDay) && (!q.symbols || q.symbols.includes(t.symbol)))
          .sort((a, b) => b.tradingDay.localeCompare(a.tradingDay))
          .slice(0, q.limit);
      },
    },
    "@/lib/coach-memory": memory,
    "@/lib/coach-memory-intent": intent,
    "@/lib/coach-finance-intent": financeIntent,
    "@/lib/coach-room": room,
    "@/lib/trading/finance-period": financePeriod,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/coach-memory.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, { exports, require: (name: string) => (assert.ok(name in modules, `unexpected import ${name}`), modules[name]), Date, Error, Map, Set, Promise, console: { error: () => {}, info: () => {} } });
  const actual=exports as typeof import("../lib/firestore/coach-memory.ts");
  const server={...actual,memoryForReply:async(uid:string,c:room.Conversation,now?:Date)=>{currentConversation=c;return actual.memoryForReply(uid,c,now);}};
  return { server, reads, writes };
}

const NOW = new Date(`${TODAY}T16:00:00.000Z`);
const ask = (text: string, over: Partial<room.Conversation> = {}) => conversation({ messages: [said("m1", text)], ...over });
const tradeReads = (reads: string[]) => reads.filter((r) => r.startsWith("trades:") || r.startsWith("count:") || r.startsWith("review:"));

describe("reading history for a reply", () => {
  it("reads nothing for ordinary coaching talk", async () => {
    const { server, reads, writes } = harness();
    const c = ask("I felt rushed and anxious today.");
    assert.equal(await server.memoryForReply("owner", c, NOW), c);
    assert.deepEqual([reads, writes], [[], []]);
  });

  it("asks which account, reading no trades, when Vertsai can't tell", async () => {
    const { server, reads, writes } = harness();
    const next = await server.memoryForReply("owner", ask("How did I trade last week?"), NOW);
    assert.deepEqual({ ...next.memoryAsk }, { request: "m1", on: "m1", options: [], two: false });
    assert.deepEqual(next.memory, []);
    assert.deepEqual(reads, ["accounts:owner"], "only the account names, never every account's trades");
    assert.deepEqual(JSON.parse(JSON.stringify(writes)), [{ id: "c1", update: { memoryAsk: { request: "m1", on: "m1", options: [], two: false } } }]);
  });

  it("reads the account the answer names, for the question that was asked", async () => {
    const { server, reads } = harness();
    const c = conversation({ messages: [said("m1", "How did I trade last week?"), said("m2", "Which account?", "coach"), said("m3", "QA Coach")], memoryAsk: { request: "m1", on: "m1", options: [], two: false } });
    const next = await server.memoryForReply("owner", c, NOW);
    assert.equal(next.memoryAsk, null);
    assert.equal(next.memory[0].accountId, "qa");
    assert.match(next.memory[0].sheet.headline, /QA Coach, last week/);
    assert.ok(reads.includes("trades:owner:qa:2026-09-28..2026-10-04::limit 401"), "one account, one bounded span");
  });

  it("uses the conversation's own account without asking, and a named one over it", async () => {
    const scoped = { accountScope: { kind: "account", basis: "day", account: { id: "qa", name: "QA Coach" } } } as const;
    const own = harness();
    const next = await own.server.memoryForReply("owner", ask("What usually happens after I take three losses?", scoped), NOW);
    assert.equal(next.memory[0].accountId, "qa");
    assert.equal(rows(next.memory[0].sheet, "After 3 losing trades in a row")["Times it happened"], "1");
    const named = harness();
    const other = await named.server.memoryForReply("owner", ask("Look at my MAX50 trades from last month.", scoped), NOW);
    assert.equal(other.memory[0].accountId, "max");
    assert.ok(named.reads.some((r) => r.startsWith("trades:owner:max:2026-09-01..2026-09-30")));
    assert.ok(!named.reads.some((r) => r.startsWith("trades:owner:qa")), "never the other account");
    assert.equal(other.memory[0].sheet.sections[0].rows.find((r) => r.label === "Instrument"), undefined, "an account's name is not an instrument");
  });

  it("checks an instrument against the account's own trades before filtering by it", async () => {
    const { server, reads } = harness();
    const next = await server.memoryForReply("owner", ask("Look at my last 10 SYNA trades on QA Coach"), NOW);
    assert.ok(reads.some((r) => r.startsWith('count:owner:accountId=="qa",symbolin["SYNA"')));
    assert.match(next.memory[0].sheet.headline, /latest 10 SYNA trades/);
  });

  it("matches a setup from the trader's playbook", async () => {
    const { server } = harness({ tradesFor: () => [trade("2026-09-28", "09:40", 100, { setup: { setupId: "s1" } as FactTrade["setup"] }), trade("2026-09-29", "09:40", -50)] });
    const next = await server.memoryForReply("owner", ask("How has my QA Opening Range setup been performing recently on QA Coach?"), NOW);
    assert.equal(rows(next.memory[0].sheet, "What Vertsai looked at")["Playbook setup"], "QA Opening Range (synthetic QA)");
    assert.equal(rows(next.memory[0].sheet, "Result").Trades, "1 trade");
  });

  it("reuses what it already holds instead of reading again", async () => {
    const first = harness();
    const held = await first.server.memoryForReply("owner", ask("How did QA Coach do last week?"), NOW);
    const again = harness();
    const c = { ...held, messages: [...held.messages, said("m2", "ok", "coach"), said("m3", "Look again at last week on QA Coach")] };
    const next = await again.server.memoryForReply("owner", c, NOW);
    assert.deepEqual(tradeReads(again.reads), [], "a closed week is read once");
    assert.equal(next.memory[0].key, held.memory[0].key);
  });

  it("reads a period that reaches today again once it may have changed", async () => {
    const first = harness();
    const held = await first.server.memoryForReply("owner", ask("How is QA Coach doing this week?"), NOW);
    const c = { ...held, messages: [...held.messages, said("m2", "ok", "coach"), said("m3", "How is QA Coach doing this week now?")] };
    const soon = harness();
    await soon.server.memoryForReply("owner", c, new Date(NOW.getTime() + 60_000));
    assert.deepEqual(tradeReads(soon.reads), []);
    const later = harness();
    await later.server.memoryForReply("owner", c, new Date(NOW.getTime() + 11 * 60_000));
    assert.ok(tradeReads(later.reads).length > 0);
  });

  it("keeps at most MEMORY_KEPT, most recently used first, and writes only its own fields", async () => {
    let c = ask("How did QA Coach do last week?");
    for (const text of ["How did QA Coach do last month?", "How is QA Coach doing this month?", "How did QA Coach do yesterday?"]) {
      const h = harness();
      c = await h.server.memoryForReply("owner", { ...c, messages: [...c.messages, said(`x${c.messages.length}`, "ok", "coach"), said(`y${c.messages.length}`, text)] }, NOW);
      for (const w of h.writes) assert.deepEqual(Object.keys(w.update).sort(), ["memory", "memoryAsk"]);
    }
    assert.equal(c.memory.length, room.MEMORY_KEPT);
    assert.match(c.memory[0].sheet.headline, /yesterday/);
  });

  it("never reads beyond the bound for one span", async () => {
    const { server, reads } = harness({ tradesFor: () => Array.from({ length: MEMORY_TRADES_MAX + 50 }, () => trade("2026-09-15", "09:30", 100)) });
    const next = await server.memoryForReply("owner", ask("How was September on QA Coach?"), NOW);
    assert.ok(reads.every((r) => !r.startsWith("trades:") || /limit (\d+)$/.exec(r)![1] <= String(MEMORY_TRADES_MAX + 1)));
    assert.match(next.memory[0].sheet.gaps.join(" "), /Vertsai read only the latest 400/);
  });

  it("reads nothing of another trader's, whatever the conversation says", async () => {
    const { server, reads } = harness();
    const next = await server.memoryForReply("intruder", ask("Look at my QA Coach trades last week", { accountScope: { kind: "account", basis: "day", account: { id: "qa", name: "QA Coach" } } }), NOW);
    assert.deepEqual(next.memory, []);
    assert.deepEqual(tradeReads(reads), []);
  });

  it("says history couldn't be read, never \"no trades\", and stores nothing so the next ask tries again", async () => {
    const { server, writes } = harness({ fail: true });
    const next = await server.memoryForReply("owner", ask("How did QA Coach do last week?"), NOW);
    assert.match(next.memory[0].sheet.gaps[0], /couldn't read this trading history just now/);
    assert.deepEqual(writes, []);
  });

  it("revalidates a day review current scope instead of relying on unversioned facts", async () => {
    const { server, reads } = harness();
    const day = conversation({ subject: { kind: "day", accountId: "qa", tradingDay: "2026-10-05" }, facts: { headline: "Monday 5 Oct", sections: [], gaps: [] }, accountScope: { kind: "account", basis: "day", account: { id: "qa", name: "QA Coach" } }, messages: [said("m1", "How did I trade on 5 Oct?")] });
    const next=await server.memoryForReply("owner",day,NOW);
    assert.equal(next.memory.length,1);
    assert.equal(next.facts,null);
    assert.equal(next.factsAt,null);
    assert.ok(tradeReads(reads).length>0);
    assert.equal(day.facts?.headline,"Monday 5 Oct","input historical facts remain unchanged");
  });

  it("leaves conversations from before account scopes exactly as they were", async () => {
    const { server, reads } = harness();
    const legacy = ask("How did I trade last week?", { accountScope: null });
    assert.equal(await server.memoryForReply("owner", legacy, NOW), legacy);
    assert.deepEqual(reads, []);
  });
});

/* ─────────────────────────────────────────── in the reply pipeline ───── */

describe("in the reply pipeline", () => {
  function deps(reservation: Awaited<ReturnType<ReplyDeps["reserve"]>>, prepared: string[]): ReplyDeps {
    const c = conversation();
    return {
      enabled: () => true,
      coachFor: () => coachById("female")!,
      getConversation: async () => c,
      activeCommitments: async () => [],
      repliesToday: async () => 0,
      dailyLimit: 100,
      countReply: async () => {},
      verifyAppCheck: async () => true,
      reserve: async () => reservation,
      complete: async () => ({ kind: "stored", conversation: c }),
      settle: async () => {},
      dispatch: async () => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "ok" }] } }] }),
      prepareFinance: async (_uid, conv) => (prepared.push("finance"), conv),
      prepareMemory: async (_uid, conv) => (prepared.push("memory"), conv),
      log: () => {},
    };
  }
  const request = { uid: "owner", profile, conversationId: "c1", appCheckToken: "token", retryOf: null };

  it("reads history only after the reply is reserved, after Finance, once", async () => {
    const prepared: string[] = [];
    const attempt = { id: "a1", forMessageId: "m1", status: "dispatching", reason: null, at: TODAY } as const;
    const outcome = await runCoachReply(deps({ kind: "reserved", attempt, conversation: conversation() }, prepared), request);
    assert.equal(outcome.dispatched, 1);
    assert.deepEqual(prepared, ["finance", "memory"]);
  });

  it("reads nothing for a duplicate, in-flight or refused request", async () => {
    for (const kind of ["in-progress", "answered", "full", "unresolved"] as const) {
      const prepared: string[] = [];
      const outcome = await runCoachReply(deps({ kind, conversation: conversation() }, prepared), request);
      assert.equal(outcome.dispatched, 0, kind);
      assert.deepEqual(prepared, [], kind);
    }
  });

  it("still replies, without history, when reading it throws", async () => {
    const prepared: string[] = [];
    const attempt = { id: "a1", forMessageId: "m1", status: "dispatching", reason: null, at: TODAY } as const;
    const d = { ...deps({ kind: "reserved", attempt, conversation: conversation() }, prepared), prepareMemory: async () => Promise.reject(new Error("boom")) };
    assert.equal((await runCoachReply(d, request)).dispatched, 1);
  });
});

describe("asking again", () => {
  it("tells the coach when an answer didn't settle which account", async () => {
    const { MEMORY_ACCOUNT_ASK_AGAIN } = await import("../lib/coach-ai.ts");
    const c = conversation({ memoryAsk: { request: "m1", on: "m3", options: [], two: false }, messages: [said("m1", "last week?"), said("m2", "Which account?", "coach"), said("m3", "the main one")] });
    const built = buildCoachPrompt(coachById("female")!, profile, c, []);
    assert.ok(built.ok && built.prompt.system.includes(MEMORY_ACCOUNT_ASK_AGAIN) && !built.prompt.system.includes(MEMORY_ACCOUNT_ASK));
  });
});

describe("while asking which account", () => {
  it("offers the accounts their words fitted, puts the ask before the account note, and hides older history", async () => {
    const { MEMORY_ASK_OVERRIDES } = await import("../lib/coach-ai.ts");
    const old = { headline: "Trading history: QA Coach, last month", sections: [], gaps: [] };
    const c = conversation({
      accountScope: { kind: "account", basis: "day", account: { id: "qa", name: "QA Coach" } },
      memory: [entry(old)],
      memoryAsk: { request: "m1", on: "m1", options: ["QA Personal (populated)", "QA Personal (empty)"], two: false },
    });
    const built = buildCoachPrompt(coachById("female")!, profile, c, []);
    assert.ok(built.ok);
    assert.ok(built.prompt.system.includes(MEMORY_ASK_OVERRIDES));
    assert.match(built.prompt.system, /Their words fit more than one account: QA Personal \(populated\) and QA Personal \(empty\)\. Offer those by name\./);
    assert.ok(!built.prompt.system.includes(old.headline));
  });
});

describe("a reply that repeats its instructions", () => {
  it("is refused, never stored", async () => {
    const { readGeminiResponse, echoesInstructions } = await import("../lib/coach-ai.ts");
    const leaked = 'Check under "TRADING HISTORY": they asked about their trading... This comes before the ACCOUNT note above. Which account do you mean?';
    assert.ok(echoesInstructions(leaked));
    assert.deepEqual(readGeminiResponse({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: leaked }] } }] }), { ok: false, reason: "malformed" });
    assert.ok(!echoesInstructions("Which account do you mean: QA Personal (empty) or QA Personal (populated)?"));
    assert.ok(!echoesInstructions("Vertsai shows 3 losing trades in a row twice in the last 90 days."));
  });
});

/* ─────────────────────────────────── two accounts, each on its own ───── */

const accountA = { id: "max", name: "MAX50", capitalKind: "evaluation", currency: "USD", timezone: "America/New_York" } as const;
const accountB = { id: "f100", name: "Funded 100K", capitalKind: "funded", currency: "USD", timezone: "America/New_York" } as const;
const pairRequest = (period = p("2026-09-01", "2026-09-30", "last month", "month")): MemoryRequest => ({ analysis: "accounts", accounts: [{ id: "max", name: "MAX50" }, { id: "f100", name: "Funded 100K" }], period, ...noFilter });

describe("comparing two accounts, computed by Vertsai", () => {
  const a = [trade("2026-09-10", "09:40", 65460, { accountId: "max" }), trade("2026-09-11", "09:40", -20000, { accountId: "max" })];
  const b = [trade("2026-09-15", "09:40", 99900, { accountId: "f100" })];

  it("keeps each account's figures under its own heading, from its own trades only", () => {
    const sheet = memorySheet({ ...inputs(pairRequest(), [full(a), full(b)]), account: accountA, accounts: [accountA, accountB] });
    assert.equal(rows(sheet, "MAX50 (Evaluation)")["Net result"], "+$454.60");
    assert.equal(rows(sheet, "MAX50 (Evaluation)").Trades, "2 trades");
    assert.equal(rows(sheet, "Funded 100K (Funded)")["Net result"], "+$999.00");
    assert.ok(!sheet.sections.some((s) => s.rows.some((r) => r.value.includes("+$1,453.60"))), "never one combined result");
  });

  it("gives the side-by-side figures itself, and flags capital that differs", () => {
    const sheet = memorySheet({ ...inputs(pairRequest(), [full(a), full(b)]), account: accountA, accounts: [accountA, accountB] });
    const side = rows(sheet, "Side by side: MAX50 against Funded 100K");
    assert.equal(side.Trades, "2 on MAX50, 1 on Funded 100K");
    assert.equal(side["Net result"], "+$454.60 on MAX50, +$999.00 on Funded 100K");
    assert.equal(side["Net result difference"], "-$544.40 (MAX50 against Funded 100K)");
    assert.equal(side["Win rate"], "50% on MAX50, 100% on Funded 100K (-50 points)");
    assert.ok(sheet.sections.every((section) => section.rows.every((r) => r.source === "computed" || r.source === "record")));
    assert.match(sheet.gaps.join(" "), /evaluation capital and Funded 100K is funded capital/);
  });

  it("never states a money difference across currencies", () => {
    const eur = { ...accountB, currency: "EUR" } as const;
    const sheet = memorySheet({ ...inputs(pairRequest(), [full(a), full(b.map((t) => ({ ...t, currency: "EUR" })))]), account: accountA, accounts: [accountA, eur] });
    assert.equal(rows(sheet, /^Side by side/)["Net result difference"], undefined);
    assert.match(sheet.gaps.join(" "), /not compared as money/);
  });

  it("says plainly when one account has no trades", () => {
    const sheet = memorySheet({ ...inputs(pairRequest(), [full(a), full([])]), account: accountA, accounts: [accountA, accountB] });
    assert.match(sheet.gaps.join(" "), /No trades are recorded on Funded 100K/);
    assert.equal(rows(sheet, /^Side by side/)["Net result difference"], undefined, "no difference against nothing");
    assert.doesNotMatch(sheet.gaps.join(" "), /not compared as money/, "the same currency is never said to differ");
  });
});

describe("incomplete history stays identified as incomplete", () => {
  const partial: SpanRead = { trades: [trade("2026-09-28", "09:40", 100)], complete: false, total: 900 };
  for (const request of [
    { analysis: "summary", period: p("2026-01-01", "2026-09-30", "this year", "range"), ...noFilter },
    { analysis: "after-losses", streak: 3, sameDay: false, period: p("2026-01-01", "2026-09-30", "this year", "range"), ...noFilter },
    { analysis: "weekday", period: p("2026-01-01", "2026-09-30", "this year", "range"), ...noFilter },
  ] as MemoryRequest[]) {
    it(`for ${request.analysis}: in the sheet, read back from storage, and in what the coach is told`, () => {
      const sheet = memorySheet(inputs(request, [partial]));
      assert.equal(sheet.incomplete, true);
      assert.match(sheet.gaps.join(" "), /has 900 trades; Vertsai read only the latest 400/);
      const stored = room.readFactSheet(JSON.parse(JSON.stringify(sheet)))!;
      assert.equal(room.sheetComplete(stored), false);
      const built = buildCoachPrompt(coachById("female")!, profile, conversation({ memory: [entry(stored)] }), []);
      assert.ok(built.ok && built.prompt.system.includes("History evidence: PARTIAL"));
    });
  }
  it("for a comparison of two accounts, when either read stopped short", () => {
    const sheet = memorySheet({ ...inputs(pairRequest(), [full([]), partial]), account: accountA, accounts: [accountA, accountB] });
    assert.equal(sheet.incomplete, true);
  });
  it("and a complete read is never marked incomplete", () => {
    assert.equal(memorySheet(inputs({ analysis: "summary", period: p("2026-09-28", "2026-10-04"), ...noFilter }, [full([trade("2026-09-28", "09:40", 100)])])).incomplete, undefined);
  });
});

describe("reading two accounts for a reply", () => {
  const tradeAccounts = (reads: string[]) => [...new Set(reads.filter((r) => r.startsWith("trades:")).map((r) => r.split(":")[2]))].sort();

  it("reads exactly the two named accounts, each on its own, and no third", async () => {
    const { server, reads } = harness();
    const next = await server.memoryForReply("owner", ask("Compare MAX50 and Funded 100K last month."), NOW);
    assert.deepEqual(tradeAccounts(reads), ["f100", "max"]);
    assert.deepEqual([...next.memory[0].accountIds!], ["max", "f100"]);
    const sheet = next.memory[0].sheet;
    assert.equal(rows(sheet, "MAX50 (Evaluation)")["Net result"], "+$454.60");
    assert.equal(rows(sheet, "Funded 100K (Funded)")["Net result"], "+$999.00");
    assert.ok(!JSON.stringify(sheet).includes("QA Coach"), "the third account is nowhere in the evidence");
  });

  it("needs no date to see a comparison of two named accounts", async () => {
    const { server, reads } = harness();
    const next = await server.memoryForReply("owner", ask("Compare MAX50 and Funded 100K."), NOW);
    assert.equal(next.memory[0].accountIds?.length, 2);
    assert.ok(reads.some((r) => r.includes(":2026-09-07..2026-10-06:")), "the last 30 days");
  });

  it("finds the second account from its kind when only one other account is that kind", async () => {
    const { server } = harness();
    const next = await server.memoryForReply("owner", ask("Compare my MAX50 with my funded account this month."), NOW);
    assert.deepEqual([...next.memory[0].accountIds!], ["max", "f100"]);
  });

  it("asks which two, reading no trades, when a comparison names more than two or none", async () => {
    for (const text of ["Which account have I been trading better on?", "Compare MAX50, Funded 100K and QA Coach this month"]) {
      const { server, reads } = harness();
      const next = await server.memoryForReply("owner", ask(text), NOW);
      assert.equal(next.memoryAsk?.two, true, text);
      assert.deepEqual(next.memory, []);
      assert.deepEqual(tradeAccounts(reads), [], text);
    }
  });

  it("takes dates given in the answer", async () => {
    const { server, reads } = harness();
    const c = conversation({ messages: [said("m1", "Which account have I been trading better on?"), said("m2", "Which two?", "coach"), said("m3", "MAX50 and Funded 100K, over last month")], memoryAsk: { request: "m1", on: "m1", options: [], two: true } });
    await server.memoryForReply("owner", c, NOW);
    assert.ok(reads.some((r) => r.startsWith("trades:owner:max:2026-09-01..2026-09-30")) && reads.some((r) => r.startsWith("trades:owner:f100:2026-09-01..2026-09-30")));
  });

  it("reads the two the trader names when answering", async () => {
    const { server, reads } = harness();
    const c = conversation({ messages: [said("m1", "Which account have I been trading better on?"), said("m2", "Which two?", "coach"), said("m3", "MAX50 and QA Coach")], memoryAsk: { request: "m1", on: "m1", options: [], two: true } });
    const next = await server.memoryForReply("owner", c, NOW);
    assert.deepEqual([...next.memory[0].accountIds!], ["max", "qa"]);
    assert.deepEqual(tradeAccounts(reads), ["max", "qa"]);
  });

  it("keeps a single-account comparison of two periods on one account", async () => {
    const { server, reads } = harness();
    const next = await server.memoryForReply("owner", ask("Compare this week with last week on QA Coach"), NOW);
    assert.equal(next.memory[0].accountIds, undefined);
    assert.deepEqual(tradeAccounts(reads), ["qa"]);
  });

  it("stays on the pair for a plain follow-up, and never answers a streak question for two accounts at once", async () => {
    const first = harness();
    const held = await first.server.memoryForReply("owner", ask("Compare MAX50 and Funded 100K last month."), NOW);
    const follow = harness();
    const next = await follow.server.memoryForReply("owner", { ...held, messages: [...held.messages, said("m2", "ok", "coach"), said("m3", "And how did this month go?")] }, NOW);
    assert.deepEqual([...next.memory[0].accountIds!], ["max", "f100"]);
    const streak = harness();
    const asked = await streak.server.memoryForReply("owner", { ...held, messages: [...held.messages, said("m2", "ok", "coach"), said("m3", "What usually happens after I take three losses?")] }, NOW);
    assert.equal(asked.memoryAsk?.two, false, "one account at a time for a pattern: the coach asks which");
  });
});

describe("the coach and two accounts", () => {
  it("is told the comparison is two accounts, each on its own, never to be combined", async () => {
    const { MEMORY_ACCOUNTS_ASK } = await import("../lib/coach-ai.ts");
    const sheet = memorySheet({ ...inputs(pairRequest(), [full([]), full([])]), account: accountA, accounts: [accountA, accountB] });
    const scoped = conversation({ accountScope: { kind: "account", basis: "day", account: { id: "qa", name: "QA Coach" } }, memory: [{ ...entry(sheet, "max"), accountIds: ["max", "f100"] }] });
    const built = buildCoachPrompt(coachById("female")!, profile, scoped, []);
    assert.ok(built.ok && /compares two of their accounts side by side/.test(built.prompt.system) && /never add them together/.test(built.prompt.system));
    const asking = buildCoachPrompt(coachById("female")!, profile, conversation({ memoryAsk: { request: "m1", on: "m1", options: [], two: true } }), []);
    assert.ok(asking.ok && asking.prompt.system.includes(MEMORY_ACCOUNTS_ASK));
  });
});


it("memory financial/review evidence is identical when an old stored trade carries legacy prose",()=>{
  const clean=trade("2026-10-08","09:40",12345);
  const legacy={...clean,journal:{notes:"Legacy note secret",reflection:"Legacy reflection secret"}};
  const review={tradeId:clean.id,setupContext:{state:"none" as const},adherence:"yes" as const,execution:"clean" as const,factors:[],wentWell:"Saved review evidence",differently:null,mindset:null,revision:1,createdAt:"2026-10-08T14:00:00.000Z",updatedAt:"2026-10-08T14:00:00.000Z"};
  const evidence=inputs({analysis:"last-trades",count:1,...noFilter},[full([clean])],{reviews:new Map([[clean.id,review]])});
  const expected=memorySheet(evidence);
  const actual=memorySheet({...evidence,reads:[full([legacy])]});
  assert.deepEqual(actual,expected);assert.doesNotMatch(JSON.stringify(actual),/Legacy note secret|Legacy reflection secret/);
});
