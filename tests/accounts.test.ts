import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  accountsDerivedFrom,
  addToTotals,
  canSeedFundedFrom,
  nextFundedSequence,
  seedFundedFrom,
  suggestFundedName,
  accountsInLineage,
  checkDeletable,
  describeDeletionRefusal,
  sourceAccountOf,
  canCombineFinancially,
  checkLineage,
  deriveCapitalKind,
  emptyTotals,
  groupByCapitalKind,
  isEvaluationPhase,
  isFundedPhase,
  isPropPhase,
  populatedSegments,
  PROP_PHASES,
  PROP_PHASE_LABELS,
  PROP_PHASE_SHORT_LABELS,
  isLivePhase,
  resolveLineageId,
  CAPITAL_KINDS,
  PROP_STARTING_PHASES,
  validateAccountInput,
  type AccountCategory,
  type AccountInput,
  type TradingAccount,
} from "../lib/trading/accounts.ts";
import { MARKETS, MARKET_SPECS, normaliseMarkets } from "../lib/trading/markets.ts";
import {
  addMoney,
  currencyExponent,
  currencyOptions,
  isCurrency,
  parseAmountToMinor,
} from "../lib/trading/money.ts";
import {
  parseScope,
  resolveScope,
  scopeMixesCapitalKinds,
  segmentsInScope,
  serialiseScope,
} from "../lib/trading/scope.ts";

function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  const base: TradingAccount = {
    id: "acc-1",
    name: "25K Evaluation #1",
    category: "prop",
    markets: ["stocks"],
    currency: "USD",
    capitalKind: "evaluation",
    status: "active",
    broker: null,
    startingBalanceMinor: null,
    propFirm: "Trade The Pool",
    accountSizeMinor: 2_500_000,
    phase: "evaluation_active",
    lineageId: "acc-1",
    sourceAccountId: null,
    timezone: "America/New_York",
    dayBoundaryMinutes: 0,
    rules: null,
    externalIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  return { ...base, ...overrides };
}

function input(overrides: Partial<AccountInput> = {}): AccountInput {
  return {
    name: "25K Evaluation #1",
    category: "prop",
    markets: ["stocks"],
    currency: "USD",
    propFirm: "Trade The Pool",
    accountSize: "25000",
    // Required of every account now, so the fixture carries one and the tests that are
    // about its absence say so explicitly.
    startingBalance: "25000",
    phase: "evaluation_active",
    ...overrides,
  };
}

describe("capitalKind", () => {
  it("treats a cash account as cash", () => {
    assert.equal(deriveCapitalKind({ category: "cash" }), "cash");
  });

  it("treats every evaluation phase as evaluation money", () => {
    for (const phase of PROP_PHASES.filter(isEvaluationPhase)) {
      assert.equal(deriveCapitalKind({ category: "prop", phase }), "evaluation");
    }
  });

  it("treats every funded phase as funded money", () => {
    for (const phase of PROP_PHASES.filter(isFundedPhase)) {
      assert.equal(deriveCapitalKind({ category: "prop", phase }), "funded");
    }
  });

  it("cannot be asked about a prop account without a phase", () => {
    // The guarantee is in the type: { category: "prop" } has no valid form without a
    // phase, so there is no call that could return a guessed kind. Asserted at runtime
    // too, in case the signature is ever loosened.
    // @ts-expect-error a prop account must supply a phase
    assert.throws(() => deriveCapitalKind({ category: "prop" }));
  });

  it("survives a passed evaluation without becoming funded", () => {
    // Passing does not convert the account. The funded account is a separate record.
    assert.equal(
      deriveCapitalKind({ category: "prop", phase: "evaluation_passed" }),
      "evaluation",
    );
  });

  it("recognises only real phases", () => {
    assert.equal(isPropPhase("funded_active"), true);
    assert.equal(isPropPhase("funded_active_lol"), false);
    assert.equal(isPropPhase(null), false);
    assert.equal(isPropPhase(undefined), false);
  });
});

describe("the financial rule", () => {
  it("refuses to combine different capital kinds", () => {
    assert.equal(
      canCombineFinancially(
        { capitalKind: "evaluation", currency: "USD" },
        { capitalKind: "funded", currency: "USD" },
      ),
      false,
    );
    assert.equal(
      canCombineFinancially(
        { capitalKind: "cash", currency: "USD" },
        { capitalKind: "funded", currency: "USD" },
      ),
      false,
    );
  });

  it("refuses to combine the same kind in different currencies", () => {
    assert.equal(
      canCombineFinancially(
        { capitalKind: "cash", currency: "USD" },
        { capitalKind: "cash", currency: "CAD" },
      ),
      false,
    );
  });

  it("allows the same kind in the same currency", () => {
    assert.equal(
      canCombineFinancially(
        { capitalKind: "funded", currency: "USD" },
        { capitalKind: "funded", currency: "USD" },
      ),
      true,
    );
  });

  it("keeps each kind in its own segment and never sums across them", () => {
    let totals = emptyTotals("USD");
    totals = addToTotals(totals, { capitalKind: "cash", currency: "USD", minor: 10_000 });
    totals = addToTotals(totals, { capitalKind: "funded", currency: "USD", minor: 50_000 });
    totals = addToTotals(totals, {
      capitalKind: "evaluation",
      currency: "USD",
      minor: 900_000,
    });

    assert.equal(totals.cash, 10_000);
    assert.equal(totals.funded, 50_000);
    assert.equal(totals.evaluation, 900_000);

    // The guarantee: there is no combined figure anywhere on the object.
    assert.equal("total" in totals, false);
    assert.deepEqual(Object.keys(totals).sort(), [
      "cash",
      "currency",
      "evaluation",
      "funded",
    ]);
  });

  it("accumulates within a segment", () => {
    let totals = emptyTotals("USD");
    totals = addToTotals(totals, { capitalKind: "funded", currency: "USD", minor: 100 });
    totals = addToTotals(totals, { capitalKind: "funded", currency: "USD", minor: -40 });
    assert.equal(totals.funded, 60);
    assert.equal(totals.cash, null);
  });

  it("refuses unsafe segment values and aggregate overflow", () => {
    assert.throws(
      () => addToTotals(emptyTotals("USD"), {
        capitalKind: "cash", currency: "USD", minor: Number.MAX_SAFE_INTEGER + 1,
      }),
      /safe integer range/,
    );
    const full = addToTotals(emptyTotals("USD"), {
      capitalKind: "cash", currency: "USD", minor: Number.MAX_SAFE_INTEGER,
    });
    assert.throws(
      () => addToTotals(full, { capitalKind: "cash", currency: "USD", minor: 1 }),
      /safe integer range/,
    );
  });

  it("throws rather than silently converting a foreign currency", () => {
    assert.throws(
      () =>
        addToTotals(emptyTotals("USD"), {
          capitalKind: "cash",
          currency: "CAD",
          minor: 1,
        }),
      /Refusing to add CAD into USD/,
    );
  });

  it("reports only the segments that carry a figure", () => {
    let totals = emptyTotals("USD");
    assert.deepEqual(populatedSegments(totals), []);
    totals = addToTotals(totals, { capitalKind: "cash", currency: "USD", minor: 0 });
    assert.deepEqual(populatedSegments(totals), ["cash"]);
  });

  it("refuses to add money across currencies", () => {
    assert.throws(
      () => addMoney({ minor: 1, currency: "USD" }, { minor: 1, currency: "CAD" }),
      /Refusing to add USD to CAD/,
    );
  });
});

describe("lineage", () => {
  const passed = account({
    id: "eval-1",
    phase: "evaluation_passed",
    lineageId: "eval-1",
  });

  it("links a funded account to a passed evaluation from the same firm", () => {
    const check = checkLineage(passed, {
      id: "funded-1",
      category: "prop",
      phase: "funded_active",
      propFirm: "Trade The Pool",
    });
    assert.deepEqual(check, { ok: true });
  });

  it("refuses an evaluation that has not been marked passed", () => {
    const check = checkLineage(account({ id: "eval-1", phase: "evaluation_active" }), {
      category: "prop",
      phase: "funded_active",
      propFirm: "Trade The Pool",
    });
    assert.equal(check.reason, "source-not-passed-evaluation");
  });

  it("refuses a target that is not funded", () => {
    const check = checkLineage(passed, {
      category: "prop",
      phase: "evaluation_active",
      propFirm: "Trade The Pool",
    });
    assert.equal(check.reason, "target-not-funded");
  });

  it("refuses a different firm", () => {
    const check = checkLineage(passed, {
      category: "prop",
      phase: "funded_active",
      propFirm: "Another Firm",
    });
    assert.equal(check.reason, "different-firm");
  });

  it("refuses a self link and a missing source", () => {
    assert.equal(
      checkLineage(passed, {
        id: "eval-1",
        category: "prop",
        phase: "funded_active",
        propFirm: "Trade The Pool",
      }).reason,
      "self-link",
    );
    assert.equal(
      checkLineage(null, {
        category: "prop",
        phase: "funded_active",
        propFirm: "Trade The Pool",
      }).reason,
      "source-not-found",
    );
  });

  it("puts a funded account in its evaluation's lineage, and others in their own", () => {
    assert.equal(resolveLineageId("funded-1", passed), "eval-1");
    assert.equal(resolveLineageId("cash-1", null), "cash-1");
  });

  it("allows several funded accounts to come from one evaluation", () => {
    const fundedA = account({
      id: "funded-1",
      phase: "funded_active",
      capitalKind: "funded",
      lineageId: "eval-1",
      sourceAccountId: "eval-1",
      createdAt: "2026-02-01T00:00:00.000Z",
    });
    const fundedB = account({
      id: "funded-2",
      phase: "funded_active",
      capitalKind: "funded",
      lineageId: "eval-1",
      sourceAccountId: "eval-1",
      createdAt: "2026-03-01T00:00:00.000Z",
    });

    const lineage = accountsInLineage([fundedB, passed, fundedA], "eval-1");
    assert.deepEqual(
      lineage.map((a) => a.id),
      ["eval-1", "funded-1", "funded-2"],
    );
  });

  it("keeps unrelated evaluations in separate lineages", () => {
    const second = account({ id: "eval-2", lineageId: "eval-2" });
    assert.deepEqual(
      accountsInLineage([passed, second], "eval-2").map((a) => a.id),
      ["eval-2"],
    );
  });
});

describe("validation", () => {
  it("accepts a prop account and derives its capital kind", () => {
    const result = validateAccountInput(input());
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.draft.capitalKind, "evaluation");
    assert.equal(result.draft.accountSizeMinor, 2_500_000);
    assert.equal(result.draft.propFirm, "Trade The Pool");
  });

  it("derives funded capital kind from a funded phase", () => {
    const result = validateAccountInput(input({ phase: "funded_active" }));
    assert.equal(result.ok && result.draft.capitalKind, "funded");
  });

  it("never accepts a caller-supplied capital kind", () => {
    const hostile = { ...input(), capitalKind: "cash" } as AccountInput;
    const result = validateAccountInput(hostile);
    // Computed from category + phase, so the injected value is ignored entirely.
    assert.equal(result.ok && result.draft.capitalKind, "evaluation");
  });

  it("requires a name, a market and a currency", () => {
    const result = validateAccountInput(
      input({ name: "  ", markets: [], currency: "XYZ" }),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.ok(result.errors.name);
    assert.ok(result.errors.markets);
    assert.ok(result.errors.currency);
  });

  it("rejects an invalid account category instead of inferring prop", () => {
    const result = validateAccountInput(
      input({ category: "" as AccountCategory }),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.errors.category, "Choose an account type.");
  });

  it("requires firm, size and phase for a prop account", () => {
    const result = validateAccountInput(
      input({ propFirm: "", accountSize: "", phase: "" }),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.ok(result.errors.propFirm);
    assert.ok(result.errors.accountSize);
    assert.ok(result.errors.phase);
  });

  it("returns a specific message for every invalid Account Edit field", () => {
    const result = validateAccountInput(
      input({
        accountSize: "",
        timezone: "not/a-timezone",
        rules: { dailyLossLimit: "not-money" },
      }),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.errors.accountSize, "Enter an account size.");
    assert.equal(result.errors.timezone, "Choose a valid timezone.");
    assert.equal(
      result.errors["rules.dailyLossLimit"],
      "Enter a valid daily loss limit.",
    );
  });

  it("rejects a phase that is not in the enum", () => {
    const result = validateAccountInput(input({ phase: "funded_active_lol" }));
    assert.equal(result.ok, false);
  });

  it("refuses a prop account with no phase instead of assuming evaluation", () => {
    for (const missing of ["", undefined]) {
      const result = validateAccountInput(input({ phase: missing }));
      assert.equal(result.ok, false, `phase ${JSON.stringify(missing)} was accepted`);
      if (result.ok) return;
      assert.equal(result.errors.phase, "Choose the current phase.");
    }
  });

  it("offers only active phases as starting choices", () => {
    assert.deepEqual([...PROP_STARTING_PHASES], ["evaluation_active", "funded_active"]);
    for (const phase of PROP_STARTING_PHASES) {
      assert.equal(validateAccountInput(input({ phase })).ok, true);
    }
  });

  it("accepts a cash account with an optional broker omitted", () => {
    const result = validateAccountInput({
      name: "Personal",
      category: "cash",
      markets: ["stocks", "options"],
      currency: "USD",
      startingBalance: "10000",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.draft.capitalKind, "cash");
    assert.equal(result.draft.broker, null);
    assert.equal(result.draft.startingBalanceMinor, 1_000_000);
    assert.equal(result.draft.phase, null);
  });

  it("rejects a malformed balance instead of coercing it", () => {
    const result = validateAccountInput({
      name: "Personal",
      category: "cash",
      markets: ["stocks"],
      currency: "USD",
      startingBalance: "twenty five thousand",
    });
    assert.equal(result.ok, false);
  });
});

describe("markets and money parsing", () => {
  it("drops unknown markets and de-duplicates", () => {
    assert.deepEqual(
      normaliseMarkets(["forex", "stocks", "stocks", "bonds", 7, null]),
      ["stocks", "forex"],
    );
  });

  it("accepts any real ISO 4217 code and rejects nonsense", () => {
    for (const code of ["USD", "JPY", "NGN", "ZAR", "SGD", "INR", "AUD", "CHF"]) {
      assert.equal(isCurrency(code), true, `${code} was rejected`);
    }
    for (const code of ["", "US", "USDD", "ZZZ", "usd!", 42, null]) {
      assert.equal(isCurrency(code), false, `${String(code)} was accepted`);
    }
    // Lowercase is normalised by the validator, not accepted raw into storage.
    assert.equal(isCurrency("usd"), true);
  });

  it("offers common currencies first without limiting the rest", () => {
    const { common, others } = currencyOptions();
    assert.deepEqual(common, ["USD", "CAD", "EUR", "GBP", "AUD", "JPY", "CHF", "NZD"]);
    assert.ok(others.length > 50, "the full ISO list should be available");
    assert.equal(others.includes("USD"), false, "common codes are not repeated");
    assert.deepEqual(others, [...others].sort(), "the server snapshot is ordered by code");
  });

  it("keeps two currencies financially separate", () => {
    const usd = validateAccountInput(input({ currency: "USD" }));
    const jpy = validateAccountInput(input({ currency: "JPY", name: "JPY eval" }));
    assert.ok(usd.ok && jpy.ok);
    if (!usd.ok || !jpy.ok) return;

    // Same capital kind, different currency: still refused.
    assert.equal(
      canCombineFinancially(
        { capitalKind: usd.draft.capitalKind, currency: usd.draft.currency },
        { capitalKind: jpy.draft.capitalKind, currency: jpy.draft.currency },
      ),
      false,
    );
    assert.throws(() =>
      addToTotals(emptyTotals("USD"), {
        capitalKind: "evaluation",
        currency: "JPY",
        minor: 1,
      }),
    );
  });

  it("parses amounts into integer minor units, per currency", () => {
    assert.equal(parseAmountToMinor("25000", "USD"), 2_500_000);
    assert.equal(parseAmountToMinor("25,000.50", "USD"), 2_500_050);
    assert.equal(parseAmountToMinor("-12.3", "USD"), -1_230);
    assert.equal(parseAmountToMinor("abc", "USD"), null);
    assert.equal(parseAmountToMinor("", "USD"), null);
  });

  it("knows each currency's minor-unit exponent", () => {
    assert.equal(currencyExponent("USD"), 2);
    assert.equal(currencyExponent("CAD"), 2);
    assert.equal(currencyExponent("JPY"), 0);
    assert.equal(currencyExponent("KWD"), 3);
  });

  it("reads the same text as different amounts in different currencies", () => {
    // 1250 minor units is $12.50, ¥1,250 and KD1.250 — the integer alone means nothing
    // without its currency, which is why they always travel together.
    assert.equal(parseAmountToMinor("12.50", "USD"), 1250);
    assert.equal(parseAmountToMinor("1250", "JPY"), 1250);
    assert.equal(parseAmountToMinor("1.250", "KWD"), 1250);
  });

  it("refuses more decimals than the currency has", () => {
    assert.equal(parseAmountToMinor("10.005", "USD"), null, "USD has 2 decimals");
    assert.equal(parseAmountToMinor("12.5", "JPY"), null, "JPY has none");
    assert.equal(parseAmountToMinor("1.2345", "KWD"), null, "KWD has 3");
  });
});

describe("markets", () => {
  it("supports all six instrument classes", () => {
    assert.deepEqual(
      [...MARKETS],
      ["stocks", "options", "futures", "forex", "cfds", "crypto"],
    );
  });

  it("gives every market a label and a quantity unit", () => {
    for (const market of MARKETS) {
      assert.ok(MARKET_SPECS[market].label, `${market} has no label`);
      assert.ok(MARKET_SPECS[market].quantityUnit, `${market} has no quantity unit`);
    }
  });

  it("keeps existing accounts valid after the two new markets were added", () => {
    // Accounts written before cfds and crypto existed only ever stored the original
    // four, and must still normalise and validate unchanged.
    assert.deepEqual(normaliseMarkets(["stocks", "options", "futures", "forex"]), [
      "stocks",
      "options",
      "futures",
      "forex",
    ]);
    assert.equal(validateAccountInput(input({ markets: ["stocks"] })).ok, true);
  });

  it("accepts the new markets on an account", () => {
    for (const market of ["cfds", "crypto"]) {
      const result = validateAccountInput(input({ markets: [market] }));
      assert.equal(result.ok, true, `${market} was rejected`);
      if (!result.ok) return;
      assert.deepEqual(result.draft.markets, [market]);
    }
  });

  it("does not let a market become a capital kind", () => {
    // cfds and crypto are instrument classes. capitalKind stays exactly three values.
    const result = validateAccountInput(
      input({ markets: ["crypto", "cfds"], phase: "funded_active" }),
    );
    assert.equal(result.ok && result.draft.capitalKind, "funded");
    assert.deepEqual([...CAPITAL_KINDS], ["cash", "funded", "evaluation"]);
  });
});

describe("deletion", () => {
  const evaluation = account({ id: "eval-1", phase: "evaluation_passed" });
  const funded = account({
    id: "funded-1",
    name: "25K Funded #1",
    phase: "funded_active",
    capitalKind: "funded",
    sourceAccountId: "eval-1",
    lineageId: "eval-1",
  });

  it("allows deleting an account nothing depends on", () => {
    assert.deepEqual(
      checkDeletable({ dependentAccounts: [], ownedRecordCount: 0 }),
      { ok: true },
    );
  });

  it("refuses to delete an evaluation a funded account came from", () => {
    const check = checkDeletable({
      dependentAccounts: accountsDerivedFrom([evaluation, funded], "eval-1"),
      ownedRecordCount: 0,
    });
    assert.equal(check.ok, false);
    if (check.ok) return;
    assert.equal(check.reason, "lineage-referenced");
    assert.deepEqual(check.dependents.map((a) => a.id), ["funded-1"]);
    assert.match(describeDeletionRefusal(check) ?? "", /25K Funded|Funded/);
  });

  it("refuses when the account still owns records, so trades cannot be orphaned", () => {
    // ownedRecordCount is zero until trades exist; the guard is already in place.
    const check = checkDeletable({ dependentAccounts: [], ownedRecordCount: 12 });
    assert.equal(check.ok, false);
    if (check.ok) return;
    assert.equal(check.reason, "has-records");
    assert.match(describeDeletionRefusal(check) ?? "", /12 records/);
  });

  it("never cascades — a refusal names what blocks it", () => {
    const check = checkDeletable({
      dependentAccounts: [funded],
      ownedRecordCount: 0,
    });
    const message = describeDeletionRefusal(check) ?? "";
    assert.match(message, /cannot be deleted/);
    assert.match(message, /archive/i);
  });

  it("resolves both directions of lineage for the overview", () => {
    const all = [evaluation, funded];
    assert.equal(sourceAccountOf(all, funded)?.id, "eval-1");
    assert.equal(sourceAccountOf(all, evaluation), null);
    assert.deepEqual(accountsDerivedFrom(all, "eval-1").map((a) => a.id), ["funded-1"]);
    assert.deepEqual(accountsDerivedFrom(all, "funded-1"), []);
  });
});

describe("creating a funded account from a passed evaluation", () => {
  const passed = account({
    id: "eval-1",
    name: "50K Evaluation #1",
    phase: "evaluation_passed",
    propFirm: "Made The Pool",
    accountSizeMinor: 5_000_000,
    startingBalanceMinor: 5_000_000,
    markets: ["stocks", "forex"],
    currency: "USD",
    lineageId: "eval-1",
  });

  it("offers the shortcut only on a passed evaluation", () => {
    assert.equal(canSeedFundedFrom(passed), true);
  });

  it("refuses an active evaluation", () => {
    assert.equal(canSeedFundedFrom(account({ phase: "evaluation_active" })), false);
  });

  it("refuses a failed evaluation", () => {
    assert.equal(canSeedFundedFrom(account({ phase: "evaluation_failed" })), false);
  });

  it("refuses a cash account", () => {
    assert.equal(
      canSeedFundedFrom(
        account({ category: "cash", phase: null, capitalKind: "cash" }),
      ),
      false,
    );
  });

  it("refuses an account that is already funded", () => {
    for (const phase of ["funded_active", "funded_closed"] as const) {
      assert.equal(canSeedFundedFrom(account({ phase })), false, phase);
    }
  });

  it("prefills firm, size, currency, markets, phase and the source", () => {
    const seed = seedFundedFrom(passed);
    assert.ok(seed);
    if (!seed) return;
    assert.equal(seed.sourceAccountId, "eval-1");
    assert.equal(seed.propFirm, "Made The Pool");
    assert.equal(seed.accountSizeMinor, 5_000_000);
    assert.equal(seed.startingBalanceMinor, 5_000_000);
    assert.equal(seed.currency, "USD");
    assert.deepEqual(seed.markets, ["stocks", "forex"]);
    assert.equal(seed.phase, "funded_active");
    assert.equal(seed.category, "prop");
    assert.equal(seed.sourceLabel, "Made The Pool — 50K Evaluation #1");
  });

  it("suggests an editable name and never mutates the evaluation", () => {
    const before = structuredClone(passed);
    const seed = seedFundedFrom(passed);
    assert.equal(seed?.suggestedName, "50K Funded #1");
    assert.equal(suggestFundedName("Personal", 1), "Personal — Funded #1");
    // The seed is a copy in every direction.
    assert.deepEqual(passed, before);
    seed?.markets.push("crypto");
    assert.deepEqual(passed.markets, before.markets);
  });

  it("returns nothing for anything that cannot seed, so a tampered URL prefills nothing", () => {
    for (const phase of ["evaluation_active", "evaluation_failed", "funded_active"] as const) {
      assert.equal(seedFundedFrom(account({ phase })), null, phase);
    }
  });

  it("rejects a foreign evaluation id server-side", () => {
    // The action resolves the id against the caller's own accounts. An id that is not
    // in that list resolves to null, and checkLineage refuses it outright.
    const mine = [passed];
    const foreign = mine.find((a) => a.id === "someone-elses-evaluation") ?? null;
    assert.equal(foreign, null);
    assert.equal(
      checkLineage(foreign, {
        category: "prop",
        phase: "funded_active",
        propFirm: "Made The Pool",
      }).reason,
      "source-not-found",
    );
  });

  it("produces a funded account with the right source and lineage", () => {
    const seed = seedFundedFrom(passed);
    assert.ok(seed);
    if (!seed) return;

    // The shortcut submits the ordinary create form, so it runs the ordinary validator.
    const result = validateAccountInput({
      name: seed.suggestedName,
      category: "prop",
      markets: seed.markets,
      currency: seed.currency,
      propFirm: seed.propFirm ?? "",
      accountSize: String((seed.accountSizeMinor ?? 0) / 100),
      // Seeded from the evaluation, and required like every other account's.
      startingBalance: String((seed.startingBalanceMinor ?? 0) / 100),
      phase: seed.phase,
      sourceAccountId: seed.sourceAccountId,
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.draft.capitalKind, "funded");
    assert.equal(result.draft.sourceAccountId, "eval-1");
    assert.deepEqual(checkLineage(passed, { id: "funded-1", ...result.draft }), {
      ok: true,
    });
    assert.equal(resolveLineageId("funded-1", passed), "eval-1");
  });

  it("still allows several funded accounts from the one evaluation", () => {
    const seed = seedFundedFrom(passed);
    assert.ok(seed);
    if (!seed) return;
    for (const id of ["funded-1", "funded-2"]) {
      assert.equal(resolveLineageId(id, passed), "eval-1");
      assert.deepEqual(
        checkLineage(passed, {
          id,
          category: "prop",
          phase: "funded_active",
          propFirm: seed.propFirm,
        }),
        { ok: true },
      );
    }
  });

  it("numbers the funded series as it grows", () => {
    const funded = (id: string, name: string) =>
      account({
        id,
        name,
        phase: "funded_active",
        capitalKind: "funded",
        sourceAccountId: "eval-1",
        lineageId: "eval-1",
      });

    // First: nothing has come from this evaluation yet.
    assert.equal(seedFundedFrom(passed, [])?.suggestedName, "50K Funded #1");

    // Second.
    const one = [funded("f1", "50K Funded #1")];
    assert.equal(seedFundedFrom(passed, one)?.suggestedName, "50K Funded #2");

    // Third.
    const two = [...one, funded("f2", "50K Funded #2")];
    assert.equal(seedFundedFrom(passed, two)?.suggestedName, "50K Funded #3");
  });

  it("ignores funded accounts that came from a different evaluation", () => {
    const all = [
      passed,
      account({
        id: "other-eval",
        name: "25K Evaluation #1",
        phase: "evaluation_passed",
        lineageId: "other-eval",
      }),
      account({
        id: "other-funded",
        name: "25K Funded #7",
        phase: "funded_active",
        capitalKind: "funded",
        sourceAccountId: "other-eval",
        lineageId: "other-eval",
      }),
    ];

    // accountsDerivedFrom is the only source of the count, so an unrelated series —
    // even one numbered #7 — cannot advance this one.
    const descendants = accountsDerivedFrom(all, "eval-1");
    assert.deepEqual(descendants, []);
    assert.equal(seedFundedFrom(passed, descendants)?.suggestedName, "50K Funded #1");
  });

  it("counts a hand-named descendant even though it has no number", () => {
    const manual = account({
      id: "f1",
      name: "Live account",
      phase: "funded_active",
      capitalKind: "funded",
      sourceAccountId: "eval-1",
      lineageId: "eval-1",
    });

    assert.equal(nextFundedSequence([manual]), 2);
    assert.equal(seedFundedFrom(passed, [manual])?.suggestedName, "50K Funded #2");
  });

  it("never suggests a number already in use", () => {
    const funded = (id: string, name: string) =>
      account({
        id,
        name,
        phase: "funded_active",
        capitalKind: "funded",
        sourceAccountId: "eval-1",
        lineageId: "eval-1",
      });

    // Two accounts, but one is numbered #5: the count alone would suggest #3.
    const gappy = [funded("f1", "50K Funded #1"), funded("f5", "50K Funded #5")];
    assert.equal(nextFundedSequence(gappy), 6);
    assert.equal(seedFundedFrom(passed, gappy)?.suggestedName, "50K Funded #6");
  });

  it("leaves the evaluation untouched however many descendants exist", () => {
    const before = structuredClone(passed);
    const many = [1, 2, 3].map((n) =>
      account({
        id: `f${n}`,
        name: `50K Funded #${n}`,
        phase: "funded_active",
        capitalKind: "funded",
        sourceAccountId: "eval-1",
        lineageId: "eval-1",
      }),
    );
    assert.equal(seedFundedFrom(passed, many)?.suggestedName, "50K Funded #4");
    assert.deepEqual(passed, before);
  });

  it("leaves the manual path working with no seed at all", () => {
    const manual = validateAccountInput(
      input({ phase: "funded_active", sourceAccountId: "eval-1" }),
    );
    assert.equal(manual.ok, true);
    assert.equal(manual.ok && manual.draft.capitalKind, "funded");
    assert.equal(manual.ok && manual.draft.sourceAccountId, "eval-1");
  });
});

describe("scope", () => {
  const cash = account({ id: "cash-1", category: "cash", capitalKind: "cash", phase: null });
  const evaluation = account({ id: "eval-1" });
  const funded = account({ id: "funded-1", capitalKind: "funded", phase: "funded_active" });
  const all = [cash, evaluation, funded];

  it("round-trips through serialise and parse", () => {
    for (const scope of [
      { kind: "all" } as const,
      { kind: "capital", capitalKind: "funded" } as const,
      { kind: "account", accountId: "acc-1" } as const,
    ]) {
      assert.deepEqual(parseScope(serialiseScope(scope)), scope);
    }
  });

  it("falls back to all accounts for anything unrecognised", () => {
    for (const value of ["", "nonsense", "capital:gold", "account:../../etc", 42, null]) {
      assert.deepEqual(parseScope(value), { kind: "all" });
    }
  });

  it("resolves an unknown account id to nothing rather than to everything", () => {
    assert.deepEqual(resolveScope({ kind: "account", accountId: "someone-else" }, all), []);
  });

  it("filters by capital kind", () => {
    assert.deepEqual(
      resolveScope({ kind: "capital", capitalKind: "funded" }, all).map((a) => a.id),
      ["funded-1"],
    );
  });

  it("flags a mixed scope so a view cannot show one headline figure", () => {
    assert.deepEqual(segmentsInScope(all), ["cash", "funded", "evaluation"]);
    assert.equal(scopeMixesCapitalKinds(all), true);
    assert.equal(scopeMixesCapitalKinds([funded]), false);
  });

  it("groups accounts by capital kind", () => {
    const grouped = groupByCapitalKind(all);
    assert.deepEqual(grouped.cash.map((a) => a.id), ["cash-1"]);
    assert.deepEqual(grouped.funded.map((a) => a.id), ["funded-1"]);
    assert.deepEqual(grouped.evaluation.map((a) => a.id), ["eval-1"]);
  });
});

/*
 * The short phase label, for a list already grouped by the kind of account.
 */
describe("naming a phase where the kind is already known", () => {
  it("drops the half the surrounding context already says", () => {
    assert.equal(PROP_PHASE_SHORT_LABELS.evaluation_active, "Active");
    assert.equal(PROP_PHASE_SHORT_LABELS.evaluation_passed, "Passed");
    assert.equal(PROP_PHASE_SHORT_LABELS.evaluation_failed, "Failed");
    assert.equal(PROP_PHASE_SHORT_LABELS.funded_active, "Active");
    assert.equal(PROP_PHASE_SHORT_LABELS.funded_closed, "Closed");
  });

  it("covers every phase, and leaves the full label alone", () => {
    for (const phase of PROP_PHASES) {
      assert.ok(PROP_PHASE_SHORT_LABELS[phase], phase);
      assert.ok(
        PROP_PHASE_LABELS[phase].endsWith(PROP_PHASE_SHORT_LABELS[phase]),
        `${phase}: the short label must be the tail of the long one`,
      );
      assert.notEqual(PROP_PHASE_LABELS[phase], PROP_PHASE_SHORT_LABELS[phase]);
    }
  });

  /* Only the two a trader is still trading get the live treatment. */
  it("knows which phases are still live", () => {
    assert.equal(isLivePhase("evaluation_active"), true);
    assert.equal(isLivePhase("funded_active"), true);
    for (const done of ["evaluation_passed", "evaluation_failed", "funded_closed"] as const) {
      assert.equal(isLivePhase(done), false, done);
    }
  });
});
