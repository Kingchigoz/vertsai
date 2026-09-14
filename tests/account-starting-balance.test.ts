import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  PROP_PHASES,
  validateAccountInput,
  seedFundedFrom,
  type AccountInput,
  type TradingAccount,
} from "../lib/trading/accounts.ts";
import { acceptsAccountRules } from "../lib/trading/account-lifecycle.ts";
import {
  ruleDetailRows,
  rulesDescription,
  rulesDetailPresentation,
  rulesLabel,
  rulesPhrase,
} from "../lib/trading/evaluation-rules.ts";
import { timezoneOptions } from "../lib/trading/timezone.ts";

/*
 * A starting balance is the number every later balance, drawdown and evaluation figure
 * is measured from. It used to be optional, which meant most accounts did not have one —
 * an account that does not know what it started with cannot say what it has done.
 */

const cash = (over: Partial<AccountInput> = {}): AccountInput => ({
  name: "Personal",
  category: "cash",
  markets: ["stocks"],
  currency: "USD",
  startingBalance: "10000",
  ...over,
});

const prop = (phase: string, over: Partial<AccountInput> = {}): AccountInput => ({
  name: "25K #1",
  category: "prop",
  markets: ["stocks"],
  currency: "USD",
  propFirm: "A Firm",
  accountSize: "25000",
  startingBalance: "25000",
  phase: phase as AccountInput["phase"],
  ...over,
});

describe("every new account must say what it started with", () => {
  it("refuses an evaluation without one", () => {
    const result = validateAccountInput(prop("evaluation_active", { startingBalance: "" }));
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.startingBalance);
  });

  it("refuses a funded account without one", () => {
    const result = validateAccountInput(prop("funded_active", { startingBalance: undefined }));
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.startingBalance);
  });

  it("refuses a cash account without one", () => {
    for (const missing of ["", "   ", undefined]) {
      const result = validateAccountInput(cash({ startingBalance: missing }));
      assert.equal(result.ok, false, String(missing));
    }
  });

  it("keeps the existing numeric and currency behaviour", () => {
    assert.equal(validateAccountInput(cash({ startingBalance: "10000" })).ok, true);

    // Parsed against the account's own currency: 1250 is 1250 minor units in JPY.
    const usd = validateAccountInput(cash({ startingBalance: "1250", currency: "USD" }));
    const jpy = validateAccountInput(cash({ startingBalance: "1250", currency: "JPY" }));
    assert.ok(usd.ok && jpy.ok);
    assert.equal(usd.draft.startingBalanceMinor, 125_000);
    assert.equal(jpy.draft.startingBalanceMinor, 1_250);

    // And an unreadable amount is still its own error, not the missing-value one.
    const bad = validateAccountInput(cash({ startingBalance: "twenty five thousand" }));
    assert.equal(bad.ok, false);
    assert.match(!bad.ok ? bad.errors.startingBalance! : "", /Enter an amount like/);
  });

  it("rejects zero, negative and out-of-range starting balances as field errors", () => {
    for (const startingBalance of ["0", "-1", "NaN", "Infinity", "999999999999999999999999"]) {
      const result = validateAccountInput(cash({ startingBalance }));
      assert.equal(result.ok, false, startingBalance);
      assert.match(
        !result.ok ? result.errors.startingBalance ?? "" : "",
        /Enter an amount like|valid positive starting balance/,
        startingBalance,
      );
    }
  });

  /*
   * The form is one caller. A script, an import, or a future action that builds a draft
   * by hand is another — a requirement only one caller checks is a convention.
   */
  it("is refused again at the persistence boundary", () => {
    const repository = readFileSync(new URL("../lib/firestore/accounts.ts", import.meta.url), "utf8");

    assert.match(repository, /function requireStartingBalance\(draft: AccountDraft\): void \{/);
    assert.match(repository, /Number\.isSafeInteger\(draft\.startingBalanceMinor\)/);
    assert.match(repository, /draft\.startingBalanceMinor <= 0/);
    assert.match(repository, /account needs a valid positive starting balance/);

    // Both write paths, before anything is written.
    for (const fn of ["createAccount", "updateAccount"]) {
      const body = repository.slice(repository.indexOf(`export async function ${fn}(`));
      const guard = body.indexOf("requireStartingBalance(draft);");
      assert.ok(guard > -1, fn);
      assert.ok(guard < body.indexOf("set(") || guard < body.indexOf("runTransaction"), fn);
    }

    // And never on read: accounts written before this still have to open.
    assert.match(repository, /optionalSafeInteger\(data\.startingBalanceMinor, "startingBalanceMinor"\)/);
    assert.match(repository, /Deliberately not applied on read\./);
  });

  /*
   * The read model admits the past; the write model does not. Both halves matter: drop
   * the first and legacy accounts stop opening, drop the second and the requirement is
   * back to being a convention two callers happen to honour.
   */
  it("keeps the read model nullable and the write model not", () => {
    const model = readFileSync(new URL("../lib/trading/accounts.ts", import.meta.url), "utf8");

    const stored = model.slice(model.indexOf("export interface TradingAccount"), model.indexOf("export interface AccountDraft"));
    assert.match(stored, /startingBalanceMinor: number \| null;/, "a stored account may predate this");

    const draft = model.slice(model.indexOf("export interface AccountDraft"));
    const field = draft.slice(0, draft.indexOf("propFirm:"));
    assert.match(field, /startingBalanceMinor: number;/, "a draft being written may not");
    assert.equal(/startingBalanceMinor: number \| null;/.test(field), false);
  });

  it("proves the draft's balance to the compiler rather than asserting it", () => {
    const model = readFileSync(new URL("../lib/trading/accounts.ts", import.meta.url), "utf8");
    const validator = model.slice(model.indexOf("export function validateAccountInput"));
    const upTo = validator.slice(0, validator.indexOf("draft: {"));

    // A real branch, like the phase check beside it — not a non-null assertion.
    assert.match(upTo, /if \(startingBalanceMinor === null\) \{/);
    assert.equal(
      /startingBalanceMinor!/.test(validator),
      false,
      "a non-null assertion would claim what the branch proves",
    );
  });

  it("orders the server-owned timezone snapshot deterministically", () => {
    const { common, others } = timezoneOptions();
    assert.ok(common.includes("UTC"));
    assert.equal(others.some((zone) => common.includes(zone)), false);
    assert.deepEqual(others, [...others].sort());
  });
});

/*
 * Funded accounts had no rules at all. The reasoning was that a funded account runs
 * under different terms from an evaluation — true, and not Vertsai's to decide, since
 * every field is optional. What it actually did was leave the traders held to the
 * strictest limits with nowhere to record them.
 */
describe("which accounts carry rules", () => {
  const fields = ["profitTarget", "maxLoss", "dailyLossLimit", "minTradingDays", "drawdownType"];

  it("gives a funded account the same fields an evaluation has", () => {
    const rules = { profitTarget: "3000", maxLoss: "2000", dailyLossLimit: "500", minTradingDays: "5", drawdownType: "trailing" };

    const evaluation = validateAccountInput(prop("evaluation_active", { rules }));
    const funded = validateAccountInput(prop("funded_active", { rules }));

    assert.ok(evaluation.ok && funded.ok);
    assert.deepEqual(funded.draft.rules, evaluation.draft.rules, "one structure, not two");
    assert.equal(funded.draft.rules?.maxLossMinor, 200_000);
    assert.equal(funded.draft.rules?.drawdownType, "trailing");
  });

  it("accepts rules on every prop phase, and on no cash account", () => {
    for (const phase of PROP_PHASES) {
      assert.equal(acceptsAccountRules({ category: "prop", phase }), true, phase);
      const result = validateAccountInput(prop(phase, { rules: { maxLoss: "2000" } }));
      assert.ok(result.ok, phase);
      assert.equal(result.draft.rules?.maxLossMinor, 200_000, phase);
    }

    assert.equal(acceptsAccountRules({ category: "cash", phase: null }), false);
    const personal = validateAccountInput(cash({ rules: { maxLoss: "2000" } }));
    assert.ok(personal.ok);
    assert.equal(personal.draft.rules, null, "nobody sets a drawdown limit on your own money");
  });

  it("validates a funded account's rules exactly as an evaluation's", () => {
    for (const phase of ["evaluation_active", "funded_active"]) {
      const result = validateAccountInput(prop(phase, { rules: { maxLoss: "-2000" } }));
      assert.equal(result.ok, false, phase);
      assert.ok(!result.ok && result.errors["rules.maxLoss"], phase);
    }
    assert.equal(fields.length, 5, "if a rule field is added, both kinds get it");
  });

  it("returns a field error for a rule amount beyond the safe minor-unit range", () => {
    const result = validateAccountInput(
      prop("funded_active", {
        rules: { maxLoss: "999999999999999999999999" },
      }),
    );
    assert.equal(result.ok, false);
    assert.match(!result.ok ? result.errors["rules.maxLoss"] ?? "" : "", /valid maximum loss/);
  });

  it("names them for the account they are on", () => {
    assert.equal(rulesLabel("evaluation"), "Evaluation rules");
    assert.equal(rulesLabel("funded"), "Funded rules");
    assert.equal(rulesPhrase("evaluation"), "evaluation rules");
    assert.equal(
      rulesDescription("evaluation"),
      "Your firm's targets and limits. Vertsai will use them to show progress and flag a possible breach — it will never mark the evaluation passed or failed for you, because your firm's status is the one that counts.",
    );
    assert.equal(
      rulesDescription("funded"),
      "Your firm's targets and limits. Vertsai will use them to track progress and flag possible breaches — your firm's status is always the one that counts.",
    );
  });

  it("presents configured Funded rules without evaluation outcome language", () => {
    const funded = rulesDetailPresentation("funded");
    assert.ok(funded);
    assert.equal(funded.title, "Funded rules");
    assert.match(funded.configuredDescription, /Performance now reflects its recorded Trades/);
    assert.match(funded.configuredDescription, /automated rule progress.*not calculated/i);
    assert.match(funded.emptyDescription, /Advanced settings/);
    assert.doesNotMatch(
      `${funded.title} ${funded.configuredDescription} ${funded.emptyDescription}`,
      /evaluation|passed|failed/i,
    );
  });

  it("keeps Evaluation progress contextual and excludes Cash", () => {
    const evaluation = rulesDetailPresentation("evaluation");
    assert.ok(evaluation);
    assert.equal(evaluation.title, "Evaluation progress");
    assert.match(evaluation.configuredDescription, /Performance now reflects its recorded Trades/);
    assert.match(evaluation.configuredDescription, /automated progress.*not calculated/i);
    assert.match(evaluation.emptyDescription, /profit target and limits/);
    assert.equal(rulesDetailPresentation("cash"), null);
  });

  it("shows every saved rule value through the shared detail rows", () => {
    assert.deepEqual(
      ruleDetailRows(
        {
          profitTargetMinor: 300_000,
          maxLossMinor: 200_000,
          dailyLossLimitMinor: 50_000,
          minTradingDays: 5,
          drawdownType: "eod-trailing",
        },
        "USD",
      ),
      [
        { term: "Profit target", value: "$3,000.00" },
        { term: "Maximum loss", value: "$2,000.00" },
        { term: "Daily loss limit", value: "$500.00" },
        { term: "Minimum trading days", value: "5" },
        {
          term: "Drawdown",
          value: "End-of-day trailing — follows your highest closing balance",
        },
      ],
    );
    assert.deepEqual(ruleDetailRows(null, "USD"), []);
  });
});

/*
 * An evaluation cannot become funded by editing — isAllowedPhaseTransition refuses it,
 * because that would reinterpret every trade it holds as real money. The funded account
 * is a separate record linked by lineage, so nothing it inherits is a mutation.
 */
describe("seeding a funded account from a passed evaluation", () => {
  const passed: TradingAccount = {
    id: "eval-1", name: "25K #1", category: "prop", markets: ["stocks"], currency: "USD",
    capitalKind: "evaluation", status: "active", broker: null,
    startingBalanceMinor: 2_500_000, propFirm: "A Firm", accountSizeMinor: 2_500_000,
    phase: "evaluation_passed", timezone: "UTC", dayBoundaryMinutes: 0,
    rules: { profitTargetMinor: 300_000, maxLossMinor: 200_000, dailyLossLimitMinor: null, minTradingDays: null, drawdownType: "static" },
    externalIds: [], lineageId: "eval-1", sourceAccountId: null,
    createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  };

  it("offers the evaluation's starting balance as a starting point", () => {
    const seed = seedFundedFrom(passed);
    assert.ok(seed);
    assert.equal(seed.startingBalanceMinor, 2_500_000);
    assert.equal(seed.phase, "funded_active");
  });

  /*
   * The firm holds a funded account to different limits, so prefilling them would put
   * words in its mouth. The evaluation keeps its own rules, untouched.
   */
  it("does not copy the evaluation's rules onto it", () => {
    const seed = seedFundedFrom(passed) as unknown as Record<string, unknown>;
    assert.equal("rules" in seed, false);
    assert.equal(passed.rules?.profitTargetMinor, 300_000, "the evaluation is unchanged");
  });

  it("seeds a blank balance from an evaluation that never recorded one", () => {
    const legacy = { ...passed, startingBalanceMinor: null };
    assert.equal(seedFundedFrom(legacy)?.startingBalanceMinor, null);
  });
});
