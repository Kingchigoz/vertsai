import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  DAY_NOTE_DAILY_LIMIT,
  DAY_NOTE_TRADES_MAX,
  buildDayNotePrompt,
  dayFacts,
  dayNoteVersion,
  decideDayNote,
  readDayNote,
  type FactTrade,
} from "../lib/home/day-note.ts";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const trade = (id: string, opened: string, closed: string | null, pnl: number | null, extra: Partial<FactTrade> = {}): FactTrade => ({
  id,
  symbol: "NQ",
  direction: "long",
  status: closed ? "closed" : "open",
  openedAt: opened,
  closedAt: closed,
  netPnlMinor: pnl,
  setup: null,
  ...extra,
});

const base = {
  timezone: "America/New_York",
  setupNames: new Map([["s1", "Opening range breakout"]]),
  reviews: new Map<string, "yes" | "partly" | "no" | null>([["a", "yes"]]),
  coach: { name: "Theo", style: "Be direct with me." },
  name: "Emmanuel",
  focus: "After a losing trade, wait 10 minutes before opening the next one.",
};

const TODAY = [
  trade("b", "2026-10-14T14:05:00Z", "2026-10-14T14:20:00Z", 42000, { setup: { setupId: "s1" } }),
  trade("a", "2026-10-14T13:51:00Z", "2026-10-14T14:00:00Z", -18750, { direction: "short", symbol: "ES" }),
];

/* A Gemini response carrying `text`. */
const reply = (text: string, finishReason = "STOP") => ({ candidates: [{ finishReason, content: { parts: [{ text }] } }] });

describe("the facts the note is written from", () => {
  const facts = dayFacts({ ...base, trades: TODAY });

  it("puts today's trades in the order they were opened, in the account's own clock", () => {
    assert.deepEqual(facts.trades.map((t) => [t.time, t.symbol, t.side]), [["09:51", "ES", "Short"], ["10:05", "NQ", "Long"]]);
  });

  it("carries outcomes, setups and the trader's own review answer, never an amount", () => {
    assert.deepEqual(facts.trades.map((t) => [t.outcome, t.setup, t.followed]), [["lost", null, "yes"], ["won", "Opening range breakout", null]]);
    assert.equal(facts.day, "up");
    assert.doesNotMatch(JSON.stringify(facts), /42000|18750|420|187/);
  });

  it("marks a trade opened soon after a loss", () => {
    assert.deepEqual(facts.trades.map((t) => t.soonAfterLoss), [false, true]);
  });

  it("says the day is unknown while a result is missing, and an open trade is open", () => {
    const f = dayFacts({ ...base, trades: [...TODAY, trade("c", "2026-10-14T15:00:00Z", null, null)] });
    assert.equal(f.day, "unknown");
    assert.equal(f.trades.at(-1)!.outcome, "open");
  });

  it("sends a busy day's first trades only, and says there were more", () => {
    const many = Array.from({ length: DAY_NOTE_TRADES_MAX + 4 }, (_, i) => trade(`t${String(i).padStart(2, "0")}`, `2026-10-14T14:${String(i).padStart(2, "0")}:00Z`, `2026-10-14T14:${String(i).padStart(2, "0")}:30Z`, 100));
    const f = dayFacts({ ...base, trades: many });
    assert.equal(f.trades.length, DAY_NOTE_TRADES_MAX);
    assert.equal(f.more, 4);
  });
});

describe("the version: one note per set of facts", () => {
  const facts = dayFacts({ ...base, trades: TODAY });
  it("is the same for the same facts, in any order read", () => {
    assert.equal(dayNoteVersion(facts, "m"), dayNoteVersion(dayFacts({ ...base, trades: [...TODAY].reverse() }), "m"));
  });
  it("changes when a trade is added, reviewed or the model changes", () => {
    const v = dayNoteVersion(facts, "m");
    assert.notEqual(v, dayNoteVersion(dayFacts({ ...base, trades: [...TODAY, trade("c", "2026-10-14T16:00:00Z", "2026-10-14T16:10:00Z", 500)] }), "m"));
    assert.notEqual(v, dayNoteVersion(dayFacts({ ...base, trades: TODAY, reviews: new Map([["a", "yes"], ["b", "no"]]) }), "m"));
    assert.notEqual(v, dayNoteVersion(facts, "other-model"));
  });
});

describe("the prompt", () => {
  const prompt = buildDayNotePrompt(dayFacts({ ...base, trades: TODAY }));
  it("speaks as the chosen coach, in the style the trader asked for", () => {
    assert.match(prompt.system, /You are Theo/);
    assert.match(prompt.system, /Be direct with me\./);
  });
  it("forbids figures, causes, psychology and advice", () => {
    assert.match(prompt.system, /Write no figures at all/);
    assert.match(prompt.system, /never why/);
    assert.match(prompt.system, /No financial advice/);
  });
  it("hands over today's facts and the focus, and nothing from history", () => {
    assert.match(prompt.user, /Short ES, lost/);
    assert.match(prompt.user, /opened soon after a losing trade/);
    assert.match(prompt.user, /wait 10 minutes/);
    assert.doesNotMatch(prompt.user, /\$|42000|18750/);
  });
});

describe("checking what came back", () => {
  const good = "Your first trade was a short in ES that lost, and the long in NQ came soon after it. Worth asking whether that second entry kept to your wait after a loss.";
  it("keeps a plain note", () => assert.equal(readDayNote(reply(good)), good));
  it("refuses a figure, a currency or a time", () => {
    assert.equal(readDayNote(reply(`${good.slice(0, -1)} at 10:05.`)), null);
    assert.equal(readDayNote(reply("Your day made $420 on the long in NQ, after the short in ES lost early on.")), null);
  });
  it("refuses causes, psychology, predictions and labels", () => {
    assert.equal(readDayNote(reply("The long in NQ came soon after the loss because of frustration with the short in ES.")), null);
    assert.equal(readDayNote(reply("You are too impatient after a loss, and tomorrow will be the same if nothing changes.")), null);
  });
  it("refuses one too long, too short, shouting or cut off", () => {
    assert.equal(readDayNote(reply("Good day.")), null);
    assert.equal(readDayNote(reply(`${good} ${good} ${good}`)), null);
    assert.equal(readDayNote(reply("Your first trade was a short in ES that lost, then a long in NQ won!")), null);
    assert.equal(readDayNote(reply(good, "MAX_TOKENS")), null);
  });
  it("tidies dashes and markdown", () => {
    assert.equal(readDayNote(reply("**Your first trade** was a short in ES that lost — the long in NQ came soon after it.")), "Your first trade was a short in ES that lost, the long in NQ came soon after it.");
  });
});

describe("reserving: never paying twice for the same day", () => {
  const now = new Date("2026-10-14T16:00:00Z");
  const stored = (status: "ready" | "pending" | "failed", extra = {}) => ({ version: "v1", status, text: status === "ready" ? "A note." : null, model: "m", at: now.toISOString(), ...extra });
  it("returns a note already written for these facts", () => assert.deepEqual(decideDayNote(stored("ready"), "v1", 0, now), { kind: "cached", text: "A note." }));
  it("waits for a request that holds the lease, and never retries a failure on its own", () => {
    assert.equal(decideDayNote(stored("pending", { leaseUntil: "2026-10-14T16:01:00Z" }), "v1", 0, now).kind, "in-progress");
    assert.equal(decideDayNote(stored("pending", { leaseUntil: "2026-10-14T15:59:00Z" }), "v1", 0, now).kind, "failed");
    assert.equal(decideDayNote(stored("failed"), "v1", 0, now).kind, "failed");
  });
  it("writes afresh when the facts change, within the daily allowance", () => {
    assert.equal(decideDayNote(stored("ready"), "v2", 0, now).kind, "reserve");
    assert.equal(decideDayNote(stored("failed"), "v2", DAY_NOTE_DAILY_LIMIT, now).kind, "limit");
    assert.equal(decideDayNote(null, "v1", DAY_NOTE_DAILY_LIMIT - 1, now).kind, "reserve");
  });
});

describe("the wiring", () => {
  const action = read("app/app/(home)/day-note-actions.ts");
  const page = read("app/app/(home)/page.tsx");
  it("takes the trader from the session, checks the account and today, and re-reads the facts", () => {
    assert.match(action, /const user = await getSessionUser\(\);/);
    assert.match(action, /\(await listAccounts\(user\.uid\)\)\.find\(\(a\) => a\.id === accountId\)/);
    assert.match(action, /computeTradingDay\(now, account\.timezone, account\.dayBoundaryMinutes\) !== day/);
    assert.match(action, /const read = await readDayFacts\(user\.uid, account, day\);/);
    assert.match(action, /if \(read\.version !== version\) return/);
  });
  it("verifies App Check and reserves in a transaction before any generation", () => {
    assert.ok(action.indexOf("verifyInsightsAppCheck") < action.indexOf("runTransaction"));
    assert.ok(action.indexOf("runTransaction") < action.indexOf("dispatchDayNotePrompt("));
  });
  it("never generates from the page itself", () => {
    assert.doesNotMatch(page, /dispatchDayNotePrompt|writeDayNoteAction/);
  });
});
