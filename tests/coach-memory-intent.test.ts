import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ResolvableAccount } from "../lib/coach-finance-intent.ts";
import {
  LAST_TRADES_MAX,
  accountWords,
  accountsIn,
  resolveMemoryAccounts,
  memoryRelevant,
  memoryRequest,
  periodsIn,
  previousPeriod,
  readMemoryIntent,
  requestKey,
  requestOpen,
  resolveMemoryAccount,
  setupNamedIn,
  type MemoryRequest,
  type Period,
} from "../lib/coach-memory-intent.ts";

/*
 * Trading memory, decided from the trader's words: whether they ask about their history at all,
 * which dates (resolved here, never by the model), which account, and what Vertsai should compute.
 */

const TODAY = "2026-10-06"; // a Tuesday
const span = (p: { from: string; to: string }) => `${p.from}..${p.to}`;
const periods = (text: string, today = TODAY) => periodsIn(text, today).map((p) => (p.unit === "previous-trading-day" ? p.unit : span(p)));
const found: { symbol: string | null; setup: null; previousTradingDay: string | null } = { symbol: null, setup: null, previousTradingDay: null };
const request = (text: string, extra: Partial<typeof found> = {}, today = TODAY) => memoryRequest(readMemoryIntent(text, today), { ...found, ...extra }, today);

describe("resolving the dates a trader names", () => {
  it("resolves relative days, weeks and months against the account's today", () => {
    assert.deepEqual(periods("how did today go"), ["2026-10-06..2026-10-06"]);
    assert.deepEqual(periods("and yesterday?"), ["2026-10-05..2026-10-05"]);
    assert.deepEqual(periods("this week"), ["2026-10-05..2026-10-06"], "a week starts on Monday and stops at today");
    assert.deepEqual(periods("last week"), ["2026-09-28..2026-10-04"]);
    assert.deepEqual(periods("this month"), ["2026-10-01..2026-10-06"]);
    assert.deepEqual(periods("last month"), ["2026-09-01..2026-09-30"]);
    assert.deepEqual(periods("the week before last"), ["2026-09-21..2026-09-27"], "never also read as \"last\"");
    assert.deepEqual(periods("my previous trading day"), ["previous-trading-day"]);
  });

  it("resolves explicit dates, ranges and month names, never into the future", () => {
    assert.deepEqual(periods("on 28 Sep"), ["2026-09-28..2026-09-28"]);
    assert.deepEqual(periods("Sep 28th"), ["2026-09-28..2026-09-28"]);
    assert.deepEqual(periods("what about 2026-09-30?"), ["2026-09-30..2026-09-30"]);
    assert.deepEqual(periods("from 21 Sep to 25 Sep"), ["2026-09-21..2026-09-25"]);
    assert.deepEqual(periods("between Sep 25 and Sep 21"), ["2026-09-21..2026-09-25"], "written backwards, read forwards");
    assert.deepEqual(periods("How was September?"), ["2026-09-01..2026-09-30"]);
    assert.deepEqual(periods("in december"), ["2025-12-01..2025-12-31"], "a month not reached yet this year is last year's");
    assert.deepEqual(periods("on 20 Dec"), ["2025-12-20..2025-12-20"]);
    assert.deepEqual(periods("the last 30 days"), ["2026-09-07..2026-10-06"]);
    assert.deepEqual(periods("last Monday"), ["2026-10-05..2026-10-05"]);
    assert.deepEqual(periods("on 30 Feb"), [], "a date that doesn't exist is not guessed");
  });

  it("doesn't read ordinary words as months", () => {
    assert.deepEqual(periods("May I ask you something?"), []);
    assert.deepEqual(periods("I may have rushed it"), []);
    assert.deepEqual(periods("the march higher"), []);
  });

  it("marks a period still in progress, and steps back by the same unit", () => {
    const [week] = periodsIn("this week", TODAY) as Period[];
    assert.equal(week.ongoing, true);
    assert.deepEqual(span(previousPeriod(week)), "2026-09-28..2026-10-04");
    const [month] = periodsIn("this month", TODAY) as Period[];
    assert.deepEqual(span(previousPeriod(month)), "2026-09-01..2026-09-30");
    const [range] = periodsIn("the last 7 days", TODAY) as Period[];
    assert.deepEqual(span(previousPeriod(range)), "2026-09-23..2026-09-29");
  });
});

describe("whether a message asks for trading history", () => {
  it("is for the questions in the objective", () => {
    for (const text of [
      "Look at my MAX50 trades from last month.",
      "Compare how I traded this week with the week before.",
      "What usually happens after I take three losses?",
      "Look at my last 10 NVDA trades.",
      "How have I been trading this month?",
      "Do I perform differently on Mondays?",
      "What happened after my recent losing streaks?",
    ]) assert.ok(memoryRelevant(readMemoryIntent(text, TODAY)), text);
  });

  it("is not for a time mentioned in passing, or ordinary coaching talk", () => {
    for (const text of ["Today I felt anxious", "I need to slow down after a loss.", "I took three losses in a row and walked away.", "I need to slow down", "May I ask something?", "Yesterday I couldn't sleep", "What should I focus on?"]) {
      assert.ok(!memoryRelevant(readMemoryIntent(text, TODAY)), text);
    }
  });
});

describe("what Vertsai should compute", () => {
  it("summarises one period", () => {
    const r = request("How have I been trading this month?")!;
    assert.equal(r.analysis, "summary");
    assert.equal(r.analysis === "summary" && span(r.period), "2026-10-01..2026-10-06");
  });

  it("compares two periods, the later first, and supplies the one before when only one is named", () => {
    const r = request("Compare how I traded this week with the week before.")!;
    assert.equal(r.analysis, "compare");
    assert.deepEqual(r.analysis === "compare" && r.periods.map(span), ["2026-10-05..2026-10-06", "2026-09-28..2026-10-04"]);
    const one = request("Did I trade better last month?")!;
    assert.deepEqual(one.analysis === "compare" && one.periods.map(span), ["2026-09-01..2026-09-30", "2026-08-01..2026-08-31"]);
    const reversed = request("last week vs this week results")!;
    assert.deepEqual(reversed.analysis === "compare" && reversed.periods.map(span), ["2026-10-05..2026-10-06", "2026-09-28..2026-10-04"]);
  });

  it("finds loss streaks and weekday patterns over a bounded default window", () => {
    const streak = request("What usually happens after I take three losses?")!;
    assert.deepEqual(streak.analysis === "after-losses" && [streak.streak, span(streak.period)], [3, "2026-07-09..2026-10-06"]);
    const two = request("what do I do after 2 losses in a row last month")!;
    assert.deepEqual(two.analysis === "after-losses" && [two.streak, span(two.period)], [2, "2026-09-01..2026-09-30"]);
    assert.equal(request("What happened after my recent losing streaks?")!.analysis, "after-losses");
    const habit = request("Before we get into today: what usually happens after I take three losses?")!;
    assert.equal(habit.analysis === "after-losses" && span(habit.period), "2026-07-09..2026-10-06", "a day mentioned in passing doesn't narrow a habit");
    const oneDay = request("what happened after my three losses yesterday?")!;
    assert.equal(oneDay.analysis === "after-losses" && span(oneDay.period), "2026-10-05..2026-10-05");
    const weekday = request("Do I perform differently on Mondays?")!;
    assert.equal(weekday.analysis, "weekday");
  });

  it("looks at the latest trades of an instrument, at most LAST_TRADES_MAX", () => {
    const intent = readMemoryIntent("Look at my last 10 NVDA trades.", TODAY);
    assert.deepEqual(intent.symbols, [{ token: "NVDA", explicit: true }]);
    const r = memoryRequest(intent, { ...found, symbol: "NVDA" }, TODAY)!;
    assert.deepEqual(r.analysis === "last-trades" && [r.count, r.symbol], [10, "NVDA"]);
    const many = request("my last 500 trades")!;
    assert.equal(many.analysis === "last-trades" && many.count, LAST_TRADES_MAX);
  });

  it("uses the previous trading day Vertsai found, and says so when there was none", () => {
    const r = request("how did my previous trading day go", { previousTradingDay: "2026-10-02" })!;
    assert.equal(r.analysis === "summary" && span(r.period), "2026-10-02..2026-10-02");
    const none = request("how did my previous trading day go")!;
    assert.match(none.analysis === "summary" ? none.period.label : "", /none found/);
  });

  it("asks for nothing when the message, read against their records, names nothing to look up", () => {
    assert.equal(request("How did NVDA feel to trade?"), null);
  });

  it("keys the same request the same way, and knows which can still change", () => {
    const a = request("this week vs last week")!;
    const b = request("Compare this week with last week")!;
    assert.equal(requestKey("acc1", a), requestKey("acc1", b));
    assert.notEqual(requestKey("acc1", a), requestKey("acc2", a), "another account is other evidence");
    assert.equal(requestOpen(a, TODAY), true);
    assert.equal(requestOpen(request("last month")! as MemoryRequest, TODAY), false);
  });
});

const accounts: ResolvableAccount[] = [
  { id: "max", name: "MAX50", capitalKind: "evaluation", archived: false },
  { id: "qa", name: "QA Coach (synthetic)", capitalKind: "cash", archived: false },
  { id: "fund", name: "Apex Funded", capitalKind: "funded", archived: false },
];
const clues = (over: Partial<Parameters<typeof resolveMemoryAccount>[0]> = {}) => ({ latest: "", asked: null, earlier: [], scopeAccountId: null, lastMemoryAccountId: null, ...over });

describe("which account to look at", () => {
  it("is the one the trader names, even in a conversation about another", () => {
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "look at my max50 trades last month", scopeAccountId: "qa" }), accounts), { kind: "account", accountId: "max" });
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how did my funded account do this week" }), accounts), { kind: "account", accountId: "fund" });
  });

  it("is the conversation's own account, or the last one looked at, when they name none", () => {
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how about last week?", scopeAccountId: "qa" }), accounts), { kind: "account", accountId: "qa" });
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "and the week before?", scopeAccountId: "qa", lastMemoryAccountId: "max" }), accounts), { kind: "account", accountId: "max" }, "a follow-up stays on the account just looked at");
  });

  it("is resolved by the trader's answer to \"which account?\"", () => {
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "MAX50", asked: "how did I trade last month?" }), accounts), { kind: "account", accountId: "max" });
  });

  it("is ambiguous, never all of them, when nothing settles it", () => {
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how did I trade last month?" }), accounts), { kind: "ambiguous", options: [] });
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "compare MAX50 and Apex Funded this week", scopeAccountId: "qa" }), accounts), { kind: "ambiguous", options: ["MAX50", "Apex Funded"] }, "one account at a time");
  });

  it("is their only account, and never one they don't own", () => {
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how did I trade last month?" }), [accounts[1]]), { kind: "account", accountId: "qa" });
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "last month?", scopeAccountId: "someone-elses" }), accounts), { kind: "ambiguous", options: [] });
  });

  it("never reads an account's name as an instrument", () => {
    assert.ok(accountWords(accounts).has("MAX50"));
  });
});

describe("which setup they mean", () => {
  const setups = [
    { id: "s1", name: "QA Opening Range (synthetic QA)" },
    { id: "s2", name: "Opening Range Retest" },
    { id: "s3", name: "VWAP Reclaim" },
  ];
  it("matches a setup by name, or by the words before \"setup\"", () => {
    assert.deepEqual(setupNamedIn("how has VWAP reclaim been doing", null, setups), setups[2]);
    assert.deepEqual(setupNamedIn("how has my Opening Range Retest setup done", "Opening Range Retest", setups), setups[1], "the longer name wins");
    assert.deepEqual(setupNamedIn("my QA Opening Range setup lately", "QA Opening Range", setups), setups[0]);
  });
  it("says ambiguous or nothing rather than guess", () => {
    assert.equal(setupNamedIn("my Opening Range setup", "Opening Range", setups.slice(0, 2)), "ambiguous");
    assert.equal(setupNamedIn("my breakout setup", "breakout", setups), null);
  });
});

describe("an account named as people say it", () => {
  it("accepts the name without its bracketed note, only when it names exactly one account", () => {
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "QA Coach", asked: "how did I trade last week?" }), accounts), { kind: "account", accountId: "qa" });
    const twins: ResolvableAccount[] = [...accounts, { id: "qa2", name: "QA Coach (old)", capitalKind: "cash", archived: false }];
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "QA Coach", asked: "how did I trade last week?" }), twins), { kind: "ambiguous", options: ["QA Coach (synthetic)", "QA Coach (old)"] });
  });

  it("asks, never falls back to the conversation's account, when the words name an account that doesn't settle", () => {
    const personal: ResolvableAccount[] = [...accounts, { id: "p1", name: "QA Personal (populated)", capitalKind: "cash", archived: false }, { id: "p2", name: "QA Personal (empty)", capitalKind: "cash", archived: false }];
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how did my QA Personal account trade last month?", scopeAccountId: "qa" }), personal), { kind: "ambiguous", options: ["QA Personal (populated)", "QA Personal (empty)"] });
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how did my Topstep account do last week?", scopeAccountId: "qa" }), accounts), { kind: "ambiguous", options: [] });
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how did this account do last week?", scopeAccountId: "qa" }), accounts), { kind: "account", accountId: "qa" });
    assert.deepEqual(resolveMemoryAccount(clues({ latest: "how did my main account do last week?", scopeAccountId: "qa" }), accounts), { kind: "account", accountId: "qa" });
  });
});

describe("same-day streaks only when asked", () => {
  it("counts across days by default, and within one day when the trader says so", () => {
    const general = request("What usually happens after I take three losses?")!;
    assert.equal(general.analysis === "after-losses" && general.sameDay, false);
    for (const text of ["What happens after three losses in one day?", "what do I do after 3 losses in the same session?", "after three losses in a single day, what happens?"]) {
      const r = request(text)!;
      assert.equal(r.analysis === "after-losses" && r.sameDay, true, text);
    }
    assert.notEqual(requestKey("qa", general), requestKey("qa", request("What happens after three losses in one day?")!), "they are different evidence");
  });
});

describe("which two accounts to compare", () => {
  const many: ResolvableAccount[] = [
    { id: "max", name: "MAX50", capitalKind: "evaluation", archived: false },
    { id: "f100", name: "Funded 100K", capitalKind: "funded", archived: false },
    { id: "qa", name: "QA Coach (synthetic)", capitalKind: "cash", archived: false },
    { id: "qae", name: "QA Evaluation (empty)", capitalKind: "evaluation", archived: false },
  ];
  const compare = (latest: string, over: Partial<Parameters<typeof resolveMemoryAccounts>[0]> = {}, list = many) => {
    const intent = readMemoryIntent(latest, TODAY);
    return resolveMemoryAccounts({ ...clues({ latest }), comparing: intent.compareWord, accountsPlural: intent.accountsPlural, pairAsked: false, lastPair: null, plainFollowUp: true, ...over }, list);
  };

  it("is the two the trader names, in the order written", () => {
    assert.deepEqual(compare("Compare MAX50 and Funded 100K."), { kind: "pair", accountIds: ["max", "f100"] });
    assert.deepEqual(compare("Is Funded 100K doing better than QA Coach this month?"), { kind: "pair", accountIds: ["f100", "qa"] });
  });

  it("uses a kind for the second account only when one other account is that kind", () => {
    assert.deepEqual(compare("Compare my MAX50 with my evaluation account this month."), { kind: "pair", accountIds: ["max", "qae"] });
    assert.deepEqual(compare("Compare my MAX50 with my funded account"), { kind: "pair", accountIds: ["max", "f100"] });
  });

  it("asks which two when more than two, or none, are named", () => {
    assert.deepEqual(compare("Compare MAX50, Funded 100K and QA Coach"), { kind: "ambiguous-pair", options: ["MAX50", "Funded 100K", "QA Coach (synthetic)"] });
    assert.deepEqual(compare("Which account have I been trading better on?"), { kind: "ambiguous-pair", options: [] });
    assert.deepEqual(compare("Compare all my accounts this month"), { kind: "ambiguous-pair", options: [] });
  });

  it("doesn't ask when the trader only has two accounts", () => {
    assert.deepEqual(compare("Which account have I been trading better on?", {}, many.slice(0, 2)), { kind: "pair", accountIds: ["max", "f100"] });
  });

  it("stays on one account for a comparison of periods, and continues a pair only for a plain follow-up", () => {
    assert.deepEqual(compare("compare this week with last week on MAX50"), { kind: "account", accountId: "max" });
    assert.deepEqual(compare("and last month?", { lastPair: ["max", "f100"] }), { kind: "pair", accountIds: ["max", "f100"] });
    assert.equal(compare("what happens after three losses?", { lastPair: ["max", "f100"], plainFollowUp: false }).kind, "ambiguous");
    assert.deepEqual(compare("which of my accounts is going better?", { lastPair: ["max", "f100"] }), { kind: "ambiguous-pair", options: [] }, "a question about all of them asks again");
  });

  it("finds each account once, by full name, short name or kind", () => {
    assert.deepEqual(accountsIn("QA Coach vs MAX50", many).map((a) => a.id), ["qa", "max"]);
  });

  it("keeps patterns to one account: two named for a streak question is a question, not two summaries", () => {
    assert.deepEqual(compare("What happens after three losses on MAX50 vs Funded 100K?", { plainFollowUp: false }), { kind: "ambiguous", options: ["MAX50", "Funded 100K"] });
  });

  it("is a question about history even with no date", () => {
    assert.ok(memoryRelevant(readMemoryIntent("Which account have I been trading better on?", TODAY)));
    assert.ok(memoryRelevant(readMemoryIntent("which of my accounts is going better?", TODAY)));
  });

  it("asks Vertsai for both accounts over one span, by default the last 30 days", () => {
    const r = memoryRequest(readMemoryIntent("Compare MAX50 and Funded 100K.", TODAY), { ...found, accounts: [{ id: "max", name: "MAX50" }, { id: "f100", name: "Funded 100K" }] }, TODAY)!;
    assert.equal(r.analysis, "accounts");
    assert.equal(r.analysis === "accounts" && span(r.period), "2026-09-07..2026-10-06");
    assert.match(requestKey("max", r), /^max\+f100\|accounts/);
  });
});
