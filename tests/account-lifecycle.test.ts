import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  UNUSED,
  allowedPhasesFrom,
  capitalKindForPhase,
  checkAccountEdit,
  describeEditRefusal,
  FROZEN_AFTER_FIRST_TRADE,
  hasTrades,
  isAllowedPhaseTransition,
  marketsRemovable,
  acceptsAccountRules,
  type AccountUsage,
} from "../lib/trading/account-lifecycle.ts";
import {
  PROP_PHASES,
  type AccountDraft,
  type TradingAccount,
} from "../lib/trading/accounts.ts";
import { rulesLabel, rulesPhrase, validateRulesInput } from "../lib/trading/evaluation-rules.ts";
import {
  externalIdKey,
  isExternalAccountId,
  slugifyProvider,
  validateExternalIds,
} from "../lib/trading/external-ids.ts";
import {
  isDayBoundaryMinutes,
  isTimezone,
  parseDayBoundary,
  formatDayBoundary,
} from "../lib/trading/timezone.ts";

function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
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
    timezone: "America/New_York",
    dayBoundaryMinutes: 0,
    rules: null,
    externalIds: [],
    lineageId: "acc-1",
    sourceAccountId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function draftFrom(source: TradingAccount, overrides: Partial<AccountDraft> = {}): AccountDraft {
  return {
    name: source.name,
    category: source.category,
    markets: [...source.markets],
    currency: source.currency,
    broker: source.broker,
    /*
     * The stored account may have none — accounts written before it was required still
     * exist — but a draft is something being written now, and its type says so. So the
     * conversion has to decide, which is exactly the decision the edit form makes by
     * asking. These fixtures are not about the balance, so they supply one.
     */
    startingBalanceMinor: source.startingBalanceMinor ?? 1_000_000,
    propFirm: source.propFirm,
    accountSizeMinor: source.accountSizeMinor,
    phase: source.phase,
    sourceAccountId: source.sourceAccountId,
    capitalKind: source.capitalKind,
    timezone: source.timezone,
    dayBoundaryMinutes: source.dayBoundaryMinutes,
    rules: source.rules,
    externalIds: [...source.externalIds],
    ...overrides,
  };
}

const USED: AccountUsage = { tradeCount: 3, marketsInUse: ["stocks"] };

describe("phase transitions", () => {
  it("allows movement within a capital kind", () => {
    assert.equal(isAllowedPhaseTransition("evaluation_active", "evaluation_passed"), true);
    assert.equal(isAllowedPhaseTransition("evaluation_active", "evaluation_failed"), true);
    assert.equal(isAllowedPhaseTransition("funded_active", "funded_closed"), true);
    // Correcting a mistake in the other direction stays within the kind, so it is fine.
    assert.equal(isAllowedPhaseTransition("evaluation_passed", "evaluation_active"), true);
  });

  it("never allows an evaluation to become funded", () => {
    for (const from of PROP_PHASES.filter((p) => p.startsWith("evaluation_"))) {
      for (const to of PROP_PHASES.filter((p) => p.startsWith("funded_"))) {
        assert.equal(isAllowedPhaseTransition(from, to), false, `${from} → ${to}`);
        assert.equal(isAllowedPhaseTransition(to, from), false, `${to} → ${from}`);
      }
    }
  });

  it("only ever offers phases of the same kind", () => {
    assert.deepEqual(allowedPhasesFrom("evaluation_active"), [
      "evaluation_active",
      "evaluation_passed",
      "evaluation_failed",
    ]);
    assert.deepEqual(allowedPhasesFrom("funded_active"), ["funded_active", "funded_closed"]);
  });

  it("agrees with the capital kind each phase implies", () => {
    assert.equal(capitalKindForPhase("evaluation_passed"), "evaluation");
    assert.equal(capitalKindForPhase("funded_closed"), "funded");
  });

  it("refuses the crossing edit whether or not trades exist", () => {
    const existing = account();
    const draft = draftFrom(existing, { phase: "funded_active", capitalKind: "funded" });

    for (const usage of [UNUSED, USED]) {
      const check = checkAccountEdit(existing, draft, usage);
      assert.equal(check.ok, false);
      assert.ok(
        check.refusals.some((r) => r.kind === "phase-crosses-capital-kind"),
        "expected a capital-kind refusal",
      );
    }
  });
});

describe("immutability after the first trade", () => {
  it("freezes exactly the fields that reinterpret history", () => {
    assert.deepEqual(
      [...FROZEN_AFTER_FIRST_TRADE],
      ["category", "currency", "timezone", "dayBoundaryMinutes"],
    );
  });

  it("allows every one of them to change before the first trade", () => {
    const existing = account();
    const draft = draftFrom(existing, {
      category: "cash",
      currency: "JPY",
      timezone: "Europe/London",
      dayBoundaryMinutes: 1020,
      phase: null,
      capitalKind: "cash",
    });

    assert.equal(hasTrades(UNUSED), false);
    assert.deepEqual(checkAccountEdit(existing, draft, UNUSED), { ok: true, refusals: [] });
  });

  it("refuses each of them once a trade exists", () => {
    const existing = account();

    const cases: [keyof AccountDraft, Partial<AccountDraft>][] = [
      ["currency", { currency: "JPY" }],
      ["timezone", { timezone: "Europe/London" }],
      ["dayBoundaryMinutes", { dayBoundaryMinutes: 1020 }],
    ];

    for (const [field, override] of cases) {
      const check = checkAccountEdit(existing, draftFrom(existing, override), USED);
      assert.equal(check.ok, false, `${field} was allowed to change`);
      assert.ok(
        check.refusals.some((r) => r.kind === "frozen-field" && r.field === field),
        `expected ${field} to be frozen`,
      );
    }
  });

  it("reports every refusal at once rather than the first", () => {
    const existing = account();
    const draft = draftFrom(existing, {
      currency: "JPY",
      timezone: "Europe/London",
      dayBoundaryMinutes: 1020,
    });

    const check = checkAccountEdit(existing, draft, USED);
    assert.equal(check.refusals.length, 3);
  });

  it("explains each refusal in words a trader can act on", () => {
    const existing = account();
    const check = checkAccountEdit(existing, draftFrom(existing, { currency: "JPY" }), USED);
    const message = describeEditRefusal(check.refusals[0]);
    assert.match(message, /Currency cannot be changed/);
    assert.match(message, /denominated/);
  });
});

describe("market removal", () => {
  const existing = account({ markets: ["stocks", "options"] });

  it("allows adding a market at any time", () => {
    const draft = draftFrom(existing, { markets: ["stocks", "options", "crypto"] });
    assert.equal(checkAccountEdit(existing, draft, USED).ok, true);
  });

  it("allows removing a market nothing has traded", () => {
    const usage: AccountUsage = { tradeCount: 4, marketsInUse: ["stocks"] };
    const draft = draftFrom(existing, { markets: ["stocks"] });
    assert.equal(checkAccountEdit(existing, draft, usage).ok, true);
  });

  it("refuses to remove a market that has trades", () => {
    const usage: AccountUsage = { tradeCount: 4, marketsInUse: ["stocks", "options"] };
    const draft = draftFrom(existing, { markets: ["stocks"] });
    const check = checkAccountEdit(existing, draft, usage);

    assert.equal(check.ok, false);
    const refusal = check.refusals.find((r) => r.kind === "market-in-use");
    assert.ok(refusal);
    assert.match(describeEditRefusal(refusal!), /Options cannot be removed/);
  });

  it("reports which markets are safe to remove", () => {
    const usage: AccountUsage = { tradeCount: 4, marketsInUse: ["options"] };
    assert.deepEqual(marketsRemovable(usage, ["stocks", "options"]), ["stocks"]);
  });
});

describe("prop account rules", () => {
  /*
   * Funded accounts used to be excluded, which left the traders held to the strictest
   * limits with nowhere to record them. Cash stays out: nobody imposes a maximum loss on
   * a trader's own capital.
   */
  it("belong to every prop account, and to no cash account", () => {
    for (const phase of PROP_PHASES) {
      assert.equal(acceptsAccountRules({ category: "prop", phase }), true, phase);
    }
    assert.equal(acceptsAccountRules({ category: "cash", phase: null }), false);
    assert.equal(acceptsAccountRules({ category: "prop", phase: null }), false);
  });

  it("are named for the account they are on", () => {
    assert.equal(rulesLabel("evaluation"), "Evaluation rules");
    assert.equal(rulesLabel("funded"), "Funded rules");
    assert.equal(rulesPhrase("funded"), "funded rules");
  });

  it("parses amounts in the account's currency", () => {
    const usd = validateRulesInput({ profitTarget: "3000", maxLoss: "2000" }, "USD");
    assert.ok(usd.ok);
    if (!usd.ok) return;
    assert.equal(usd.rules.profitTargetMinor, 300_000);
    assert.equal(usd.rules.maxLossMinor, 200_000);

    const jpy = validateRulesInput({ profitTarget: "300000" }, "JPY");
    assert.equal(jpy.ok && jpy.rules.profitTargetMinor, 300_000);
  });

  it("treats limits as magnitudes, not signed figures", () => {
    const result = validateRulesInput({ maxLoss: "-2000" }, "USD");
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.errors.maxLoss ?? "", /positive/);
  });

  it("catches a daily limit that could never bind", () => {
    const result = validateRulesInput({ maxLoss: "2000", dailyLossLimit: "3000" }, "USD");
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.errors.dailyLossLimit ?? "", /larger than the maximum loss/);
  });

  it("accepts an empty rule set and a partial one", () => {
    const empty = validateRulesInput({}, "USD");
    assert.ok(empty.ok);
    if (!empty.ok) return;
    assert.equal(empty.rules.profitTargetMinor, null);

    const partial = validateRulesInput({ minTradingDays: "5" }, "USD");
    assert.equal(partial.ok && partial.rules.minTradingDays, 5);
  });

  it("keeps all four supported rules optional independently", () => {
    for (const input of [
      { profitTarget: "3000" },
      { maxLoss: "2000" },
      { dailyLossLimit: "500" },
      { minTradingDays: "5" },
    ]) {
      assert.equal(validateRulesInput(input, "USD").ok, true, JSON.stringify(input));
    }
  });

  it("rejects a nonsense day count", () => {
    for (const days of ["0", "-1", "1.5", "400", "many"]) {
      assert.equal(validateRulesInput({ minTradingDays: days }, "USD").ok, false, days);
    }
  });
});

describe("external identifiers", () => {
  const mine = [
    { id: "a", name: "25K Evaluation #1", externalIds: [{ provider: "trade-the-pool", value: "123456" }] },
  ];

  it("validates shape", () => {
    assert.equal(isExternalAccountId({ provider: "trade-the-pool", value: "123456" }), true);
    assert.equal(isExternalAccountId({ provider: "Trade The Pool", value: "123456" }), false);
    assert.equal(isExternalAccountId({ provider: "ttp", value: "" }), false);
    assert.equal(isExternalAccountId({ provider: "ttp" }), false);
    assert.equal(isExternalAccountId(null), false);
  });

  it("slugifies a firm name into a provider", () => {
    assert.equal(slugifyProvider("Trade The Pool"), "trade-the-pool");
    assert.equal(slugifyProvider("Interactive Brokers"), "interactive-brokers");
    assert.equal(slugifyProvider("  FTMO!!  "), "ftmo");
  });

  it("accepts distinct identifiers", () => {
    const result = validateExternalIds(
      [{ provider: "interactive-brokers", value: "U123456" }],
      mine,
    );
    assert.equal(result.ok, true);
  });

  it("refuses the same identifier twice on one account", () => {
    const result = validateExternalIds(
      [
        { provider: "ftmo", value: "999" },
        { provider: "ftmo", value: "999" },
      ],
      [],
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.issues[0].kind, "duplicate-within-account");
  });

  it("refuses an identifier already claimed by another account, because routing would be ambiguous", () => {
    const result = validateExternalIds(
      [{ provider: "trade-the-pool", value: "123456" }],
      mine,
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.issues[0].kind, "claimed-by-other-account");
  });

  it("matches identifiers case-insensitively on the value", () => {
    assert.equal(
      externalIdKey({ provider: "ib", value: "U123" }),
      externalIdKey({ provider: "ib", value: "u123" }),
    );
  });
});

describe("timezone and trading-day boundary", () => {
  it("accepts IANA zones and rejects abbreviations", () => {
    for (const zone of ["America/New_York", "America/Edmonton", "Europe/London", "UTC"]) {
      assert.equal(isTimezone(zone), true, zone);
    }
    // EST cannot express daylight saving, so it is wrong for half the year.
    for (const bad of ["EST", "PST", "GMT+5", "", "Mars/Olympus", 42, null]) {
      assert.equal(isTimezone(bad), false, String(bad));
    }
  });

  it("parses a boundary time into minutes after midnight", () => {
    assert.equal(parseDayBoundary("00:00"), 0);
    assert.equal(parseDayBoundary("17:00"), 1020);
    assert.equal(parseDayBoundary("18:30"), 1110);
    assert.equal(parseDayBoundary("9"), 540);
    assert.equal(parseDayBoundary("0930"), 570);
  });

  it("rejects an impossible boundary", () => {
    for (const bad of ["24:00", "12:60", "-1", "noon", "", "1:2:3"]) {
      assert.equal(parseDayBoundary(bad), null, bad);
    }
  });

  it("validates the stored value", () => {
    assert.equal(isDayBoundaryMinutes(0), true);
    assert.equal(isDayBoundaryMinutes(1439), true);
    assert.equal(isDayBoundaryMinutes(1440), false);
    assert.equal(isDayBoundaryMinutes(-1), false);
    assert.equal(isDayBoundaryMinutes(1.5), false);
  });

  it("formats a boundary for display", () => {
    assert.equal(formatDayBoundary(0), "Midnight (00:00)");
    assert.equal(formatDayBoundary(1020), "17:00");
  });
});

describe("Finance records freeze account type and currency", () => {
  const FINANCE_ONLY: AccountUsage = { tradeCount: 0, marketsInUse: [], financeRecordCount: 2 };

  it("refuses a currency change once Finance records exist, with no trades", () => {
    const existing = account();
    const check = checkAccountEdit(existing, draftFrom(existing, { currency: "JPY" }), FINANCE_ONLY);
    assert.equal(check.ok, false);
    assert.deepEqual(check.refusals, [{ kind: "frozen-field", field: "currency", basis: "finance" }]);
    const message = describeEditRefusal(check.refusals[0]);
    assert.match(message, /Currency cannot be changed once this account has Finance records/);
    assert.match(message, /redenominate/);
  });

  it("refuses an account type change once Finance records exist, with no trades", () => {
    const existing = account();
    const draft = draftFrom(existing, { category: "cash", phase: null, propFirm: null, capitalKind: "cash" });
    const check = checkAccountEdit(existing, draft, FINANCE_ONLY);
    assert.equal(check.ok, false);
    assert.ok(check.refusals.some((r) => r.kind === "frozen-field" && r.field === "category" && r.basis === "finance"));
    assert.match(describeEditRefusal(check.refusals.find((r) => r.kind === "frozen-field")!), /Account type cannot be changed once this account has Finance records/);
  });

  it("leaves the trading day, name and markets editable when only Finance records exist", () => {
    const existing = account();
    const draft = draftFrom(existing, { name: "Renamed", timezone: "Europe/London", dayBoundaryMinutes: 1020 });
    assert.deepEqual(checkAccountEdit(existing, draft, FINANCE_ONLY), { ok: true, refusals: [] });
  });

  it("still allows type and currency to be corrected with no trades and no Finance records", () => {
    const existing = account();
    for (const usage of [UNUSED, { tradeCount: 0, marketsInUse: [], financeRecordCount: 0 }]) {
      assert.equal(checkAccountEdit(existing, draftFrom(existing, { currency: "JPY" }), usage).ok, true);
    }
  });

  it("reports one refusal per field when both trades and Finance records exist", () => {
    const existing = account();
    const both: AccountUsage = { tradeCount: 3, marketsInUse: ["stocks"], financeRecordCount: 1 };
    const check = checkAccountEdit(existing, draftFrom(existing, { currency: "JPY" }), both);
    assert.equal(check.refusals.filter((r) => r.kind === "frozen-field" && r.field === "currency").length, 1);
  });
});
