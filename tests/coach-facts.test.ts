import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { daySheet, factorCounts, focusSheet, prepareSheet, recentSheet, tradeSheet, weekSheet } from "../lib/coach-facts.ts";
import { factSheetText, type FactSheet } from "../lib/coach-room.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import type { TradeReview } from "../lib/trading/review.ts";
import type { Trade } from "../lib/trading/trades.ts";

/*
 * The fact sheet is Vertsai's half of every coaching conversation: computed here, shown to
 * the trader, and handed to the coach as finished text. These check it says what the
 * records say, in Vertsai's own formatting, and never adds money across accounts.
 */

const evaluation = { id: "eval", name: "MAX50", capitalKind: "evaluation", currency: "USD", timezone: "America/New_York" } as TradingAccount;
const cash = { id: "cash", name: "Schwab", capitalKind: "cash", currency: "USD", timezone: "America/New_York" } as TradingAccount;

let n = 0;
function trade(over: Partial<Trade> & { openedAt: string; netPnlMinor: number }): Trade {
  n += 1;
  return {
    id: `t${n}`,
    accountId: "eval",
    symbol: "GRML",
    direction: "short",
    status: "closed",
    quantity: "100",
    avgEntry: "16.1500",
    avgExit: "14.7700",
    closedAt: over.openedAt,
    tradingDay: over.openedAt.slice(0, 10),
    feesTotalMinor: 0,
    currency: "USD",
    market: "stocks",
    instrument: { market: "stocks" },
    journal: { setupId: null, plannedEntry: null, plannedStop: null, plannedTarget: null, executionGrade: null, rulesFollowed: [], rulesBroken: [], reflection: null, notes: null, tags: [], screenshots: [] },
    ...over,
  } as unknown as Trade;
}

const review = (tradeId: string, over: Partial<TradeReview> = {}): TradeReview =>
  ({ tradeId, adherence: "partly", execution: "okay", factors: ["early-exit"], wentWell: null, differently: null, mindset: null, ...over }) as TradeReview;

const rows = (sheet: FactSheet) => Object.fromEntries(sheet.sections.flatMap((s) => s.rows.map((r) => [r.label, r.value])));

describe("a trade's fact sheet", () => {
  const t = trade({ openedAt: "2026-09-29T13:43:00.000Z", closedAt: "2026-09-29T14:10:00.000Z", netPnlMinor: 65460, feesTotalMinor: 990 });

  it("states the trade as Vertsai records it, in the account's own time", () => {
    const sheet = tradeSheet(t, evaluation, null, null, new Map());
    const r = rows(sheet);
    assert.equal(sheet.headline, "GRML short, Tue 29 Sep, MAX50");
    assert.equal(r["Opened"], "09:43", "New York time, not UTC");
    assert.equal(r["Net result"], "+$654.60");
    assert.equal(r["Fees"], "$9.90");
    assert.equal(r["Playbook setup"], "None recorded");
    assert.equal(sheet.sections[0].rows.find((x) => x.label === "Net result")?.tone, "gain");
  });

  it("says plainly when the trade has no review, and shows the review when it has one", () => {
    assert.deepEqual(tradeSheet(t, evaluation, null, null, new Map()).gaps, ["This trade hasn't been reviewed in Vertsai yet.", "Journal was not loaded for this trade"]);
    const reviewed = tradeSheet(t, evaluation, review(t.id, { wentWell: "Waited for the retest" }), "Opening drive", new Map());
    assert.deepEqual(reviewed.gaps, ["Journal was not loaded for this trade"]);
    assert.equal(rows(reviewed)["What got in the way"], "Early exit");
    assert.equal(rows(reviewed)["What went well"], "Waited for the retest");
    assert.equal(rows(reviewed)["Playbook setup"], "Opening drive");
  });

  it("tells the coach an evaluation's profit is not money earned", () => {
    assert.match(rows(tradeSheet(t, evaluation, null, null, new Map()))["Capital"], /qualification progress, not earnings/);
    assert.match(rows(tradeSheet({ ...t, accountId: "cash" }, cash, null, null, new Map()))["Account"], /Schwab \(Cash\)/);
  });
});

describe("a day's fact sheet", () => {
  const day = [
    trade({ openedAt: "2026-09-21T14:05:00Z", netPnlMinor: -88700, symbol: "GLND" }),
    trade({ openedAt: "2026-09-21T13:30:00.000Z", netPnlMinor: 42500, direction: "long" }),
    trade({ openedAt: "2026-09-21T13:35:00Z", netPnlMinor: -15000, symbol: "NCPL" }),
  ];

  it("lists the trades in the order they were opened, whatever the instants look like", () => {
    const sheet = daySheet(evaluation, "2026-09-21", day, new Map());
    const log = sheet.sections.find((s) => s.title === "In order")!.rows.map((r) => r.label);
    assert.deepEqual(log, ["09:30", "09:35", "10:05"]);
  });

  it("adds up the day within the one account", () => {
    const r = rows(daySheet(evaluation, "2026-09-21", day, new Map()));
    assert.equal(r["Net result"], "-$612.00");
    assert.equal(r["Closed trades"], "3 (1 won, 2 lost)");
    assert.equal(r["Largest loss"], "GLND short, -$887.00");
  });

  it("marks which trades lack a review only when some have one", () => {
    const none = daySheet(evaluation, "2026-09-21", day, new Map());
    assert.ok(none.sections.find((s) => s.title === "In order")!.rows.every((r) => !/not reviewed/.test(r.value)));
    const some = daySheet(evaluation, "2026-09-21", day, new Map([[day[0].id, review(day[0].id)]]));
    assert.equal(some.sections.find((s) => s.title === "In order")!.rows.filter((r) => /not reviewed/.test(r.value)).length, 2);
  });

  it("says so when nothing was traded", () => {
    assert.deepEqual(daySheet(evaluation, "2026-09-20", day, new Map()).gaps, ["No trades are recorded on this day."]);
  });
});

describe("a week, a focus area, the session ahead and an open conversation", () => {
  const week = [
    trade({ openedAt: "2026-09-21T13:30:00Z", netPnlMinor: 1000 }),
    trade({ openedAt: "2026-09-23T13:30:00Z", netPnlMinor: -400 }),
    trade({ openedAt: "2026-09-28T13:30:00Z", netPnlMinor: 9999 }),
  ];

  it("keeps a week to its Monday to Sunday", () => {
    const r = rows(weekSheet(evaluation, "2026-09-21", week, new Map()));
    assert.equal(r["Days traded"], "2");
    assert.equal(r["Net result"], "+$6.00");
  });

  it("counts review answers for a focus area and never totals money", () => {
    const sheet = focusSheet("exits", week, new Map([[week[0].id, review(week[0].id)], [week[1].id, review(week[1].id, { factors: ["none"] })]]));
    const text = factSheetText(sheet);
    assert.equal(sheet.headline, "Working on exits");
    assert.match(text, /Reviewed: 2 of 3 trades/);
    assert.match(text, /Early exit \(1\)/);
    assert.doesNotMatch(text, /\$/);
  });

  it("does not count 'None' as something that got in the way", () => {
    assert.deepEqual(factorCounts([{ factors: ["none"] }, { factors: ["fomo", "early-exit"] }, { factors: ["fomo"] }]), [["FOMO", 2], ["Early exit", 1]]);
  });

  it("prepares from the brief, the playbook and the last day", () => {
    const sheet = prepareSheet({ focus: ["exits", "patience"] }, ["Opening drive"], { account: evaluation, tradingDay: "2026-09-23", trades: [week[1]] }, "2026-10-05");
    const r = rows(sheet);
    assert.equal(sheet.headline, "Before trading, Mon 5 Oct");
    assert.equal(r["Coaching focus"], "Exits, Patience");
    assert.equal(r["Active setups"], "Opening drive");
    assert.equal(r["Net result"], "-$4.00");
  });

  it("keeps each account's money apart in an open conversation's background", () => {
    const mixed = [...week.slice(0, 2), trade({ accountId: "cash", openedAt: "2026-09-22T13:30:00Z", netPnlMinor: 50000 })];
    const sheet = recentSheet(mixed, new Map([["eval", evaluation], ["cash", cash]]), new Map());
    const titles = sheet.sections.map((s) => s.title);
    assert.ok(titles.includes("MAX50 (Evaluation)"));
    assert.ok(titles.includes("Schwab (Cash)"));
    assert.equal(sheet.sections.find((s) => s.title === "MAX50 (Evaluation)")!.rows.find((r) => r.label === "Net result")!.value, "+$6.00");
    assert.equal(sheet.sections.find((s) => s.title === "Schwab (Cash)")!.rows.find((r) => r.label === "Net result")!.value, "+$500.00");
    assert.doesNotMatch(factSheetText(sheet), /\+\$506/);
  });
});


describe("single-trade Journal evidence",()=>{
  const t=trade({openedAt:"2026-10-08T12:00:00Z",netPnlMinor:100,journal:{setupId:null,plannedEntry:null,plannedStop:null,plannedTarget:null,executionGrade:null,rulesFollowed:[],rulesBroken:[],tags:[],screenshots:[],notes:"Legacy private note",reflection:"Legacy reflection"}});
  it("uses all four exact labels and trader provenance, never stored legacy prose",()=>{
    const entry={preTrade:"Plan first",duringTrade:"Waited",postTrade:"Checked outcome",keyTakeaway:"Keep size small"};
    const sheet=tradeSheet(t,evaluation,null,null,new Map([[t.id,entry],["foreign",{...entry,postTrade:"Foreign journal"}]]));
    assert.deepEqual(sheet.sections.find(s=>s.title==="Their journal")!.rows,[{label:"Pre-Trade",value:"Plan first",source:"trader"},{label:"During Trade",value:"Waited",source:"trader"},{label:"Post-Trade",value:"Checked outcome",source:"trader"},{label:"Key Takeaway",value:"Keep size small",source:"trader"}]);
    assert.doesNotMatch(JSON.stringify(sheet),/Legacy private note|Legacy reflection|Foreign journal|Their notes/);
    assert.equal(sheet.gaps.includes("No journal entry for this trade yet"),false);
  });
  it("skips blanks, retains partial Journal words, and caps each field at exactly1000 characters",()=>{
    const sheet=tradeSheet(t,evaluation,null,null,new Map([[t.id,{preTrade:"  ",duringTrade:null,postTrade:"x".repeat(1001),keyTakeaway:"One lesson"}]]));
    assert.deepEqual(sheet.sections.find(s=>s.title==="Their journal")!.rows,[{label:"Post-Trade",value:"x".repeat(1000),source:"trader"},{label:"Key Takeaway",value:"One lesson",source:"trader"}]);
    assert.equal(sheet.gaps.includes("No journal entry for this trade yet"),false);
  });
  it("distinguishes successful empty reads from missing and other-trade-only lookups without legacy fallback",()=>{
    const empty={preTrade:null,duringTrade:null,postTrade:null,keyTakeaway:null};
    for(const journals of [new Map(),new Map([[t.id,empty]]),new Map([["other",{...empty,postTrade:"Not this trade"}]])]){
      const sheet=tradeSheet(t,evaluation,null,null,journals);
      assert.equal(sheet.sections.some(s=>s.title==="Their journal"),false);
      assert.equal(sheet.gaps.includes("No journal entry for this trade yet"),journals.has(t.id));
      assert.equal(sheet.gaps.includes("Journal was not loaded for this trade"),!journals.has(t.id));
      assert.doesNotMatch(JSON.stringify(sheet),/Legacy private note|Legacy reflection|Not this trade/);
    }
  });
});
