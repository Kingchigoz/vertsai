import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  SECONDARY_CALL,
  TRADE_INTENT,
  accountCreatedReturn,
  isTradeIntent,
  onboardingStage,
  onboardingSteps,
  primaryCall,
  showsStartHere,
} from "../lib/trading/onboarding.ts";

/**
 * The product has one hard dependency — a trade belongs to an account — and this is
 * where it becomes an order a trader is walked through. The assertions below are the
 * journeys, not the implementation: what Home leads with, what the rail says, and when
 * it stops saying anything.
 */
describe("which stage a trader is at", () => {
  it("starts with no accounts", () => {
    assert.equal(onboardingStage({ hasAccounts: false, hasTrades: false }), "no-accounts");
  });

  it("moves on once an account exists", () => {
    assert.equal(onboardingStage({ hasAccounts: true, hasTrades: false }), "no-trades");
  });

  it("is underway once there is an account and a trade", () => {
    assert.equal(onboardingStage({ hasAccounts: true, hasTrades: true }), "underway");
  });

  /*
   * Not reachable through the product — a trade cannot be recorded without an account —
   * but if a record ever implied it, the missing account is the blocking problem.
   */
  it("treats trades without accounts as an account problem", () => {
    assert.equal(onboardingStage({ hasAccounts: false, hasTrades: true }), "no-accounts");
  });
});

describe("what Home leads with", () => {
  it("asks a brand-new trader for an account, not a trade", () => {
    const call = primaryCall("no-accounts");
    assert.equal(call.label, "Create your first account");
    assert.equal(call.href, "/app/accounts/new");
  });

  it("asks for the first trade once an account exists", () => {
    const call = primaryCall("no-trades");
    assert.equal(call.label, "Add your first trade");
    assert.equal(call.href, "/app/trades/new");
  });

  it("does not keep calling it a first trade forever", () => {
    const call = primaryCall("underway");
    assert.equal(call.label, "Add a trade");
    assert.equal(call.href, "/app/trades/new");
  });

  it("never sends anyone to a form they cannot complete", () => {
    // The account form is the only destination offered before an account exists.
    assert.equal(primaryCall("no-accounts").href.startsWith("/app/accounts"), true);
  });

  it("keeps the playbook reachable at every stage", () => {
    assert.equal(SECONDARY_CALL.label, "Define a setup");
    assert.equal(SECONDARY_CALL.href, "/app/playbook");
  });
});

describe("the getting-started rail", () => {
  it("is shown while there is something left to do", () => {
    assert.equal(showsStartHere("no-accounts"), true);
    assert.equal(showsStartHere("no-trades"), true);
  });

  it("retires rather than becoming a permanent wizard", () => {
    assert.equal(showsStartHere("underway"), false);
  });

  it("puts the account first, then the trade, then the setup", () => {
    const steps = onboardingSteps({ hasAccounts: false, hasTrades: false });
    assert.deepEqual(
      steps.map((step) => step.title),
      ["Create an account", "Record a trade", "Write a setup"],
    );
  });

  it("says what each step is for", () => {
    const [account, trade, setup] = onboardingSteps({ hasAccounts: false, hasTrades: false });
    assert.equal(account.body, "Evaluation, funded or cash — give your trades somewhere to belong.");
    assert.equal(trade.body, "What you did, and the account you traded from.");
    assert.equal(setup.body, "Your rules, in your words, before the pressure.");
  });

  it("does not imply an evaluation is where everyone begins", () => {
    const [account] = onboardingSteps({ hasAccounts: false, hasTrades: false });
    for (const kind of ["Evaluation", "funded", "cash"]) {
      assert.equal(account.body.toLowerCase().includes(kind.toLowerCase()), true);
    }
  });

  it("points each step at a route that can complete it", () => {
    const steps = onboardingSteps({ hasAccounts: false, hasTrades: false });
    assert.deepEqual(
      steps.map((step) => step.href),
      ["/app/accounts/new", "/app/trades/new", "/app/playbook"],
    );
  });

  it("marks nothing done at the start", () => {
    const steps = onboardingSteps({ hasAccounts: false, hasTrades: false });
    assert.deepEqual(steps.map((step) => step.done), [false, false, false]);
  });

  it("marks the account done once one exists, and does not ask for another", () => {
    const steps = onboardingSteps({ hasAccounts: true, hasTrades: false });
    assert.equal(steps[0].done, true);
    assert.equal(steps[1].done, false);
  });

  /* A playbook is added to for as long as somebody trades; it is never finished. */
  it("never marks the setup step done", () => {
    const steps = onboardingSteps({ hasAccounts: true, hasTrades: true });
    assert.deepEqual(steps.map((step) => step.done), [true, true, false]);
  });
});

describe("the account-to-trade handoff", () => {
  it("recognises exactly one intent", () => {
    assert.equal(isTradeIntent(TRADE_INTENT), true);
    assert.equal(isTradeIntent("trade"), true);
  });

  /*
   * The point of an enum rather than a path: nothing a caller can write turns into a
   * destination. A would-be open redirect is simply not the recognised word.
   */
  it("recognises nothing else", () => {
    for (const value of [
      "",
      "trades",
      "Trade",
      "/app/trades/new",
      "https://evil.example.com",
      "//evil.example.com",
      "javascript:alert(1)",
      null,
      undefined,
      0,
      {},
      ["trade"],
    ]) {
      assert.equal(isTradeIntent(value), false, String(value));
    }
  });

  it("returns to Add Trade with the new account selected", () => {
    assert.equal(accountCreatedReturn("acc-1"), "/app/trades/new?account=acc-1&restore=1");
  });

  it("escapes the id rather than letting it shape the URL", () => {
    assert.equal(
      accountCreatedReturn("a&b=c#d"),
      "/app/trades/new?account=a%26b%3Dc%23d&restore=1",
    );
  });

  it("always lands on Add Trade, whatever the id", () => {
    for (const id of ["../../evil", "//evil.example.com", "?x=1"]) {
      assert.equal(accountCreatedReturn(id).startsWith("/app/trades/new?account="), true);
    }
  });
});
