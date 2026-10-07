import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { RESOLUTION_LOOKBACK, financeRelevant, resolveFinanceAccount, type ResolvableAccount } from "../lib/coach-finance-intent.ts";

/*
 * Whether the trader's words make Finance relevant, and which account they mean: deterministic
 * checks over what the trader wrote, so the model never decides what Vertsai reads.
 */

describe("when Finance is relevant", () => {
  it("is when the trader talks about the money Finance keeps", () => {
    for (const text of [
      "How much was my last payout?",
      "I got paid out last week",
      "since I took money out of this account",
      "I withdrew $500",
      "how did I allocate it",
      "my deposits",
      "what's my profit split",
      "how much have I spent on my evaluation",
      "I paid for another reset",
      "the evaluation fee",
      "let's go through my finances",
      "I cashed out on Friday",
    ]) assert.ok(financeRelevant(text), text);
  });

  it("is not for ordinary trading talk, or words that only look like Finance", () => {
    for (const text of [
      "I rushed my first entry",
      "I need to reset my head after a loss",
      "how much did I make this week",
      "I exited early and left money on the table",
      "I took the trade out of boredom",
      "the opening range split into two legs",
      "preset levels",
    ]) assert.ok(!financeRelevant(text), text);
  });
});

const accounts: ResolvableAccount[] = [
  { id: "fund1", name: "QA Funded 50K", capitalKind: "funded", archived: false },
  { id: "cash1", name: "QA Personal", capitalKind: "cash", archived: false },
  { id: "eval1", name: "MAX50", capitalKind: "evaluation", archived: false },
  { id: "eval2", name: "Old Apex", capitalKind: "evaluation", archived: true },
];

describe("which account the trader means", () => {
  it("is the one they name, in any case and punctuation", () => {
    assert.deepEqual(resolveFinanceAccount(["what did max50 pay?"], accounts), { kind: "account", accountId: "eval1" });
    assert.deepEqual(resolveFinanceAccount(["The QA-Funded 50K one."], accounts), { kind: "account", accountId: "fund1" });
  });

  it("is their only account of a kind, when they name the kind", () => {
    assert.deepEqual(resolveFinanceAccount(["my funded account's payouts"], accounts), { kind: "account", accountId: "fund1" });
    assert.deepEqual(resolveFinanceAccount(["my evaluation costs"], accounts), { kind: "account", accountId: "eval1" }, "the archived evaluation doesn't make it ambiguous");
  });

  it("is ambiguous when they name none, or more than one", () => {
    assert.deepEqual(resolveFinanceAccount(["how much was my last payout?"], accounts), { kind: "ambiguous" });
    assert.deepEqual(resolveFinanceAccount(["compare QA Personal and MAX50"], accounts), { kind: "ambiguous" });
    assert.deepEqual(resolveFinanceAccount(["my funded and evaluation accounts"], accounts), { kind: "ambiguous" });
  });

  it("can come from earlier in the conversation, the most recent mention winning", () => {
    assert.deepEqual(resolveFinanceAccount(["and how was it allocated?", "ok", "my QA Personal withdrawal"], accounts), { kind: "account", accountId: "cash1" });
    assert.deepEqual(resolveFinanceAccount(["what about payouts?", "MAX50 then", "QA Personal first"], accounts), { kind: "account", accountId: "eval1" });
    const old = ["payouts?", ...Array.from({ length: RESOLUTION_LOOKBACK }, () => "hmm"), "QA Personal"];
    assert.deepEqual(resolveFinanceAccount(old, accounts), { kind: "ambiguous" }, "only recent messages establish it");
  });

  it("is never asked about when the trader has one account", () => {
    assert.deepEqual(resolveFinanceAccount(["payouts?"], [accounts[0]]), { kind: "account", accountId: "fund1" });
  });
});
