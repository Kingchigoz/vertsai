import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  buildTrialNotePrompt,
  decideTrialNote,
  readTrialNote,
  trialDays,
  trialFacts,
  weekResults,
  type StoredTrialNote,
  type TrialTrade,
} from "../lib/billing/trial-note.ts";

/*
 * King (2026-10-14): the trial-ended screen shows the coach's note on the trader's real week,
 * written ONCE by AI from counted facts, beside the week and the findings Vertsai drew itself.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const START = Date.UTC(2026, 9, 15, 15, 30);
const days = trialDays(START);
const trade = (over: Partial<TrialTrade>): TrialTrade => ({
  id: Math.random().toString(36).slice(2),
  accountId: "a",
  status: "closed",
  openedAt: "2026-10-15T14:00:00Z",
  closedAt: "2026-10-15T14:20:00Z",
  netPnlMinor: 10_000,
  tradingDay: days[0]!,
  timezone: "America/New_York",
  ...over,
});

describe("the trial week", () => {
  it("is the seven days from the trial start", () => {
    assert.deepEqual(days, ["2026-10-15", "2026-10-16", "2026-10-17", "2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21"]);
  });

  it("adds each day's known results and leaves unknown and open trades out", () => {
    const results = weekResults(days, [
      trade({ netPnlMinor: 42_000 }),
      trade({ netPnlMinor: null }),
      trade({ status: "open", netPnlMinor: 5 }),
      trade({ tradingDay: days[4], netPnlMinor: -18_550 }),
    ]);
    assert.deepEqual(results, [42_000, null, null, null, -18_550, null, null]);
  });
});

describe("the facts the note is written from", () => {
  const facts = trialFacts({
    days,
    trades: [
      trade({ tradingDay: days[0], netPnlMinor: 42_000, openedAt: "2026-10-15T14:00:00Z", closedAt: "2026-10-15T14:20:00Z" }),
      trade({ tradingDay: days[1], netPnlMinor: -30_000, openedAt: "2026-10-16T18:00:00Z", closedAt: "2026-10-16T18:10:00Z" }),
      /* Opened four minutes after that loss closed, on the same account. */
      trade({ tradingDay: days[1], netPnlMinor: -5_000, openedAt: "2026-10-16T18:14:00Z", closedAt: "2026-10-16T18:30:00Z" }),
      trade({ tradingDay: days[4], netPnlMinor: 124_000, openedAt: "2026-10-19T13:40:00Z", closedAt: "2026-10-19T14:00:00Z" }),
    ],
    coach: { name: "Nora", style: null },
    name: "Curious",
    findings: ["The trade after a loss is where results slip", "Your 9:30 hour carries the week", "A third", "A fourth"],
  });

  it("counts days, the week, the best and hardest day, mornings and the trades soon after a loss", () => {
    assert.equal(facts.tradingDays, 3);
    assert.equal(facts.trades, 4);
    assert.equal(facts.week, "up");
    assert.equal(facts.best, "Monday");
    assert.equal(facts.hardest, "Friday");
    assert.equal(facts.mornings, "up", "New York mornings: 10:00 and 09:40");
    assert.equal(facts.afternoons, "down");
    assert.deepEqual(facts.afterLoss, { trades: 1, result: "down" });
    assert.equal(facts.wins, "even");
    assert.equal(facts.findings.length, 3, "at most three findings go to the model");
  });

  it("asks for no figures, no selling, and gives the model words, not the trader's records", () => {
    const prompt = buildTrialNotePrompt(facts);
    assert.match(prompt.system, /Write no figures at all/u);
    assert.match(prompt.system, /Never mention subscribing, the price, the trial/u);
    assert.doesNotMatch(prompt.user, /\$|[0-9]{3,}/u, "no money and no ids reach the model");
  });
});

describe("the note", () => {
  it("is refused when it carries a figure (the day note's checks)", () => {
    const reply = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });
    assert.equal(readTrialNote(reply("You made $1,410 in your mornings this week, which carried everything else you did.")), null);
    assert.equal(
      readTrialNote(reply("Your mornings carried the week. After a loss you were back in quickly, and those trades gave some of it back. That is where I would start with you next.")),
      "Your mornings carried the week. After a loss you were back in quickly, and those trades gave some of it back. That is where I would start with you next.",
    );
  });

  it("is written once: never again, never retried, never twice at the same time", () => {
    const now = new Date("2026-10-22T10:00:00Z");
    const stored = (over: Partial<StoredTrialNote>): StoredTrialNote => ({ version: "v", status: "ready", text: "A note.", model: "m", at: now.toISOString(), ...over });
    assert.deepEqual(decideTrialNote(null, now), { kind: "reserve" });
    assert.deepEqual(decideTrialNote(stored({}), now), { kind: "cached", text: "A note." });
    assert.deepEqual(decideTrialNote(stored({ status: "failed", text: null }), now), { kind: "failed" });
    assert.deepEqual(decideTrialNote(stored({ status: "pending", text: null, leaseUntil: "2026-10-22T10:01:00Z" }), now), { kind: "in-progress" });
    assert.deepEqual(decideTrialNote(stored({ status: "pending", text: null, leaseUntil: "2026-10-22T09:59:00Z" }), now), { kind: "failed" });
  });

  it("is asked for only by a trader whose trial has ended, with App Check, in a reservation", () => {
    const action = read("app/app/trial-note-actions.ts");
    assert.match(action, /if \(access\.kind !== "expired" \|\| access\.reason !== "trial_ended"\) return \{ ok: false, reason: "unavailable" \};/u);
    assert.match(action, /if \(!data\.facts \|\| !data\.version\) return \{ ok: false, reason: "nothing" \};/u, "no trades, no call");
    assert.match(action, /verifyInsightsAppCheck\(appCheckToken\)/u);
    assert.match(action, /runTransaction/u);
  });
});
