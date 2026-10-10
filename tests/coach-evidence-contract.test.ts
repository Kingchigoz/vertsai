import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { coachById, type CoachProfile } from "../lib/coach.ts";
import { EVIDENCE_BLOCKS, boundedFactsText, buildCoachPrompt, figuresNotInEvidence } from "../lib/coach-ai.ts";
import { daySheet, tradeSheet } from "../lib/coach-facts.ts";
import { readConversation, readFactSheet, rowSource, type CoachMessage, type FactSheet } from "../lib/coach-room.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import type { TradeReview } from "../lib/trading/review.ts";
import type { Trade } from "../lib/trading/trades.ts";

/*
 * The evidence contract between Vertsai and Coach: Vertsai computes, the coach interprets.
 * Everything here is synthetic: the SIM account, the MES trades and the trader's words.
 */

const account = { id: "sim", name: "SIM-50K", capitalKind: "evaluation", currency: "USD", timezone: "America/New_York" } as TradingAccount;

let n = 0;
function trade(openedAt: string, netPnlMinor: number, direction: "long" | "short" = "long"): Trade {
  n += 1;
  return {
    id: `syn${n}`,
    accountId: "sim",
    symbol: "MES",
    direction,
    status: "closed",
    quantity: "1",
    avgEntry: "5800.00",
    avgExit: "5801.00",
    openedAt,
    closedAt: openedAt,
    tradingDay: openedAt.slice(0, 10),
    netPnlMinor,
    feesTotalMinor: 0,
    currency: "USD",
    market: "futures",
    instrument: { market: "futures" },
    journal: { setupId: null, plannedEntry: null, plannedStop: null, plannedTarget: null, executionGrade: null, rulesFollowed: [], rulesBroken: [], reflection: null, notes: null, tags: [], screenshots: [] },
  } as unknown as Trade;
}
const review = (tradeId: string, adherence: TradeReview["adherence"]): TradeReview =>
  ({ tradeId, adherence, execution: "okay", factors: [], wentWell: null, differently: null, mindset: null }) as unknown as TradeReview;

/* Test 2 of the 700 + LOW run, as Vertsai would now build it: four trades, the third an impulsive re-entry. */
const t1 = trade("2026-10-06T13:41:00.000Z", 6250);
const t2 = trade("2026-10-06T14:05:00.000Z", -5000, "short");
const t3 = trade("2026-10-06T14:07:00.000Z", -13750, "short");
const t4 = trade("2026-10-06T15:20:00.000Z", 4000);
const day = [t1, t2, t3, t4];
const reviewed = new Map([t1, t2, t4].map((t) => [t.id, review(t.id, "yes")] as const).concat([[t3.id, review(t3.id, "no")]]));

const profile: CoachProfile = {
  coachId: "female",
  preferredName: "Sam",
  experience: "few-years",
  goal: "profitable",
  focus: ["discipline"],
  style: "analytical",
  rhythm: "on-request",
  note: null,
  completedAt: "2026-10-01T00:00:00.000Z",
  updatedAt: null,
};
const at = "2026-10-06T16:00:00.000Z";
const trader = (id: string, text: string): CoachMessage => ({ id, role: "trader", origin: "trader", text, at });

function prompt(facts: FactSheet | null, messages: CoachMessage[] = [trader("m1", "What mattered today?")]) {
  const built = buildCoachPrompt(coachById("female")!, profile, { subject: { kind: "day", accountId: "sim", tradingDay: "2026-10-06" }, facts, factsAt: at, messages }, []);
  assert.ok(built.ok);
  return built;
}

/** The lines of one evidence block, up to the next block or the end. */
function block(system: string, heading: string): string {
  const start = system.indexOf(heading);
  if (start < 0) return "";
  const rest = system.slice(start + heading.length);
  const next = Math.min(...Object.values(EVIDENCE_BLOCKS).map((h) => rest.indexOf(h)).filter((i) => i >= 0), rest.indexOf("\n\nHOW YOU WORK"));
  return rest.slice(0, next >= 0 ? next : undefined);
}

describe("1. Vertsai's computed figures", () => {
  const sheet = daySheet(account, "2026-10-06", day, reviewed);

  it("include the subtotal the model had to work out itself last time, computed by Vertsai", () => {
    const plan = sheet.sections.find((s) => s.title === "Result by their plan answers")!;
    assert.ok(plan, "the plan split is part of the day's evidence");
    assert.deepEqual(
      plan.rows.map((r) => [r.label, r.value, rowSource(r)]),
      [
        ['Answered "Yes"', "3 trades, +$52.50", "computed"],
        ['Answered "No"', "1 trade, -$137.50", "computed"],
      ],
    );
    const totals = sheet.sections.find((s) => s.title === "The day")!.rows;
    assert.ok(totals.every((r) => rowSource(r) === "computed"));
    assert.equal(totals.find((r) => r.label === "Net result")?.value, "-$85.00");
  });

  it("are presented to the coach as Vertsai's figures, and only there", () => {
    const figures = block(prompt(sheet).prompt.system, EVIDENCE_BLOCKS.computed);
    assert.match(figures, /- Answered "Yes": 3 trades, \+\$52\.50/);
    assert.match(figures, /- Net result: -\$85\.00/);
  });
});

describe("2. records are not figures", () => {
  it("each trade in a day is a record: quotable, listed apart from the totals", () => {
    const sheet = daySheet(account, "2026-10-06", day, reviewed);
    const log = sheet.sections.find((s) => s.title === "In order")!.rows;
    assert.ok(log.every((r) => rowSource(r) === "record"));
    const system = prompt(sheet).prompt.system;
    assert.match(block(system, EVIDENCE_BLOCKS.record), /- 10:07: MES short, -\$137\.50, no setup, followed the plan: no, they said/);
    /* The same trade may also be Vertsai's "Largest loss" figure; the record line itself is never a figure. */
    assert.doesNotMatch(block(system, EVIDENCE_BLOCKS.computed), /- \d\d:\d\d: MES/);
  });

  it("each trade's own setup and review factors are on its own line, so no day-level count has to be matched to a trade", () => {
    const withSetup = { ...t1, setup: { setupId: "s1", revision: 1, associatedAt: at } } as unknown as Trade;
    const factored = new Map(reviewed).set(t3.id, { ...review(t3.id, "no"), factors: ["revenge", "poor-sizing"] } as unknown as TradeReview);
    const log = daySheet(account, "2026-10-06", [withSetup, t2, t3, t4], factored, new Map([["s1", "Opening range"]])).sections.find((s) => s.title === "In order")!.rows;
    assert.match(log[0].value, /setup: Opening range/);
    assert.match(log[2].value, /no setup, followed the plan: no, they said, what got in the way: revenge, poor sizing, they said/);
    const unknown = daySheet(account, "2026-10-06", [withSetup], reviewed).sections.find((s) => s.title === "In order")!.rows;
    assert.match(unknown[0].value, /setup: a playbook setup/, "an unknown name is not guessed");
  });

  it("the trader's review answers and Journal are their words, not Vertsai's measurements", () => {
    const sheet = tradeSheet(t3, account, { ...review(t3.id, "no"), mindset: "I wanted it back." } as TradeReview, null, new Map([[t3.id,{preTrade:"Journal plan",duringTrade:"Journal execution",postTrade:"Journal outcome",keyTakeaway:"Journal lesson"}]]));
    const system = prompt(sheet).prompt.system;
    const words = block(system, EVIDENCE_BLOCKS.trader);
    assert.match(words, /- Followed the plan: No/);
    assert.match(words, /- Mindset: I wanted it back\./);
    assert.match(block(system, EVIDENCE_BLOCKS.computed), /- Net result: -\$137\.50/);
    assert.doesNotMatch(block(system, EVIDENCE_BLOCKS.computed), /Mindset|Followed the plan: No/);
    for(const text of ["Journal plan","Journal execution","Journal outcome","Journal lesson"]) {
      assert.match(words,new RegExp(text));
      assert.doesNotMatch(block(system,EVIDENCE_BLOCKS.computed),new RegExp(text));
      assert.doesNotMatch(block(system,EVIDENCE_BLOCKS.record),new RegExp(text));
    }
  });

  it("a stored row without a source is treated as a record, never as a computed figure", () => {
    const legacy = readFactSheet({ headline: "Old sheet", sections: [{ title: "The day", rows: [{ label: "Net result", value: "+$10.00" }] }], gaps: [] })!;
    assert.equal(rowSource(legacy.sections[0].rows[0]), "record");
    assert.equal(block(prompt(legacy).prompt.system, EVIDENCE_BLOCKS.computed), "");
  });
});

describe("3. what the trader says in the conversation", () => {
  it("stays in the conversation, is never added to Vertsai's evidence, and is named as theirs", () => {
    const built = prompt(daySheet(account, "2026-10-06", day, reviewed), [trader("m1", "I think I actually made $400 on my planned trades this week.")]);
    assert.match(built.prompt.turns.at(-1)!.text, /\$400/);
    assert.doesNotMatch(built.prompt.system, /\$400/);
    assert.match(built.prompt.system, /Numbers and claims the trader makes in the conversation, or writes in their own words above, are what they told you, not Vertsai's figures/);
  });
});

describe("4–5. partial evidence is always said to be partial", () => {
  const complete = daySheet(account, "2026-10-06", day, reviewed);

  it("a whole sheet is marked complete", () => {
    const facts = boundedFactsText(complete);
    assert.equal(facts.complete, true);
    assert.match(facts.text, /^.*\nEvidence: complete\./);
    assert.equal(prompt(complete).evidence, "complete");
  });

  it("a stored sheet that lost rows when read back (41 → 40) is marked PARTIAL, never complete", () => {
    const raw = { ...complete, sections: [{ title: "In order", rows: Array.from({ length: 41 }, (_, i) => ({ label: `Row ${i}`, value: `${i}`, source: "record" })) }] };
    const conversation = readConversation("c1", { coachId: "female", subject: { kind: "open" }, title: "t", facts: raw, factsAt: at, messages: [trader("m1", "hi")], createdAt: at, updatedAt: at })!;
    assert.equal(conversation.facts!.sections[0].rows.length, 40);
    const built = prompt(conversation.facts);
    assert.equal(built.evidence, "partial");
    assert.match(built.prompt.system, /Evidence: PARTIAL\. Vertsai could not give you all of it/);
    assert.doesNotMatch(built.prompt.system, /Evidence: complete/);
    assert.match(built.prompt.system, /never describe it as their whole record or complete performance/);
  });

  it("a sheet cut for the budget is marked PARTIAL, and Vertsai's figures are kept before records", () => {
    const big: FactSheet = {
      headline: "Synthetic",
      sections: [
        { title: "Totals", rows: [{ label: "Net result", value: "-$85.00", source: "computed" }] },
        { title: "In order", rows: Array.from({ length: 40 }, (_, i) => ({ label: `Trade ${i}`, value: "x".repeat(400), source: "record" as const })) },
      ],
      gaps: [],
    };
    const facts = boundedFactsText(big);
    assert.equal(facts.complete, false);
    assert.ok(facts.omittedRows > 0);
    assert.match(facts.text, /Evidence: PARTIAL/);
    assert.match(facts.text, /- Net result: -\$85\.00/);
  });
});

describe("6–7. no figure the model would have to derive", () => {
  it("the instructions forbid deriving any new figure, and say what to do instead", () => {
    const system = prompt(daySheet(account, "2026-10-06", day, reviewed)).prompt.system;
    assert.match(system, /Only VERTSAI'S FIGURES are totals\. Never combine records or figures into a new number: no sums, subtotals, differences, averages, win rates, percentages or numeric comparisons, however simple\./);
    assert.match(system, /If they ask for a number Vertsai hasn't given you here, don't work it out\. Say Vertsai hasn't worked that out in this conversation/);
  });

  it("a figure the trader asks for that Vertsai did not compute is not supplied by the context", () => {
    /* No reviews: Vertsai has no plan split to give, so none is invented. */
    const sheet = daySheet(account, "2026-10-06", day, new Map());
    assert.equal(sheet.sections.find((s) => s.title === "Result by their plan answers"), undefined);
    const built = prompt(sheet, [trader("m1", "What was my win rate today, and what did my planned trades make?")]);
    assert.doesNotMatch(built.prompt.system, /\+\$52\.50|%/);
    /* Every money figure in the context is one Vertsai's evidence actually holds. */
    const evidence = sheet.sections.flatMap((s) => s.rows.map((r) => r.value));
    assert.deepEqual(figuresNotInEvidence(built.prompt.system, evidence), []);
  });

  it("a reply that derives a figure is caught deterministically: last run's +$52.50, before Vertsai supplied it", () => {
    const reply = "Your planned trades went two wins and one loss, netting +$52.50. That single re-entry cost -$137.50.";
    const without = prompt(daySheet(account, "2026-10-06", day, new Map()));
    assert.deepEqual(figuresNotInEvidence(reply, [without.prompt.system, ...without.prompt.turns.map((t) => t.text)]), ["52.50"]);
    const withPlan = prompt(daySheet(account, "2026-10-06", day, reviewed));
    assert.deepEqual(figuresNotInEvidence(reply, [withPlan.prompt.system, ...withPlan.prompt.turns.map((t) => t.text)]), []);
    assert.deepEqual(figuresNotInEvidence("You won 75% of your trades.", [withPlan.prompt.system]), ["75%"]);
  });
});
