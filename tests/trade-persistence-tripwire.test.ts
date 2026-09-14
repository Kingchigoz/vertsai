import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  checkAccountEdit,
  hasTrades,
  UNUSED,
  type AccountUsage,
} from "../lib/trading/account-lifecycle.ts";
import {
  checkDeletable,
  describeDeletionRefusal,
  type AccountDraft,
  type TradingAccount,
} from "../lib/trading/accounts.ts";

/**
 * A tripwire for the one deliberately incomplete thing in Phase 1.5.
 *
 * getAccountUsage() returns zeros because Trade persistence does not exist. Three
 * protections read from it — deletion refusal, field immutability and market-removal
 * refusal — and all three are dormant for exactly that reason.
 *
 * The risk is not that the stub is wrong today. It is that Phase 2 adds
 * users/{uid}/trades, everything appears to work, and those three protections quietly
 * stay off while looking on. Nothing in a code review naturally catches that.
 *
 * So this test fails the build the moment Trade persistence appears while the stub is
 * still in place, and it names the file and function to fix. It is deliberately a
 * source-level check: lib/firestore/accounts.ts imports "server-only" and uses the "@/"
 * alias, so the Node test runner cannot import it.
 */
const ROOT = new URL("..", import.meta.url).pathname;
const ACCOUNTS_REPO = join(ROOT, "lib/firestore/accounts.ts");

const PROVISIONAL_MARKER = "export const TRADE_USAGE_IS_PROVISIONAL = true;";

/** Signals that Trade persistence has arrived. Any one of them trips the wire. */
function tradePersistenceSignals(): string[] {
  const signals: string[] = [];

  if (existsSync(join(ROOT, "lib/firestore/trades.ts"))) {
    signals.push("lib/firestore/trades.ts exists");
  }
  if (existsSync(join(ROOT, "lib/firestore/executions.ts"))) {
    signals.push("lib/firestore/executions.ts exists");
  }

  for (const dir of ["lib/firestore", "lib/trading"]) {
    const full = join(ROOT, dir);
    if (!existsSync(full)) continue;
    for (const entry of readdirSync(full)) {
      if (/^(trade|execution)s?[.-]/i.test(entry)) {
        signals.push(`${dir}/${entry} exists`);
      }
    }
  }

  // A Firestore handle on a trades collection anywhere in the data layer.
  for (const dir of ["lib/firestore", "lib/trading"]) {
    const full = join(ROOT, dir);
    if (!existsSync(full)) continue;
    for (const entry of readdirSync(full)) {
      if (!entry.endsWith(".ts")) continue;
      const source = readFileSync(join(full, entry), "utf8");
      if (/\.collection\(\s*["'`]trades["'`]\s*\)/.test(source)) {
        signals.push(`${dir}/${entry} opens a "trades" collection`);
      }
    }
  }

  // Two detectors can catch the same file; report each reason once.
  return [...new Set(signals)];
}

describe("trade-persistence tripwire", () => {
  it("fails as soon as Trade persistence exists while account usage is still a stub", () => {
    const repo = readFileSync(ACCOUNTS_REPO, "utf8");
    const stillProvisional = repo.includes(PROVISIONAL_MARKER);
    const signals = tradePersistenceSignals();

    if (signals.length > 0 && stillProvisional) {
      assert.fail(
        [
          "Trade persistence has appeared but getAccountUsage() still returns zeros.",
          "",
          "Detected:",
          ...signals.map((s) => `  - ${s}`),
          "",
          "Until this is fixed, all three of these are silently switched off:",
          "  - permanent account deletion refusing while trades exist",
          "  - category/currency/timezone/dayBoundaryMinutes freezing after the first trade",
          "  - market removal refusing while trades use that market",
          "",
          "Fix: implement getAccountUsage() in lib/firestore/accounts.ts against",
          "users/{uid}/trades (count + distinct markets where accountId == accountId),",
          `then delete "${PROVISIONAL_MARKER}" from that file.`,
        ].join("\n"),
      );
    }
  });

  it("keeps the marker and the stub in step with each other", () => {
    const repo = readFileSync(ACCOUNTS_REPO, "utf8");
    const stillProvisional = repo.includes(PROVISIONAL_MARKER);

    if (stillProvisional) {
      assert.match(
        repo,
        /export async function getAccountUsage[\s\S]*?return UNUSED;/,
        "the provisional marker is present but getAccountUsage no longer returns UNUSED — remove the marker",
      );
    }
  });

  it("documents where the real implementation belongs", () => {
    const repo = readFileSync(ACCOUNTS_REPO, "utf8");
    assert.match(repo, /users\/\{uid\}\/trades/, "the target collection should be named in the file");
  });

  it("requires usage to read real trades once persistence exists", () => {
    /*
     * The other direction of the same guarantee. Once Trade persistence is present, a
     * green build must mean getAccountUsage actually reads it — not merely that
     * somebody deleted the marker. This is what stops the tripwire becoming a formality
     * that was silenced rather than satisfied.
     */
    const signals = tradePersistenceSignals();
    if (signals.length === 0) return;

    const repo = readFileSync(ACCOUNTS_REPO, "utf8");

    assert.doesNotMatch(
      repo,
      /export async function getAccountUsage[\s\S]*?return UNUSED;/,
      "getAccountUsage still returns the stub while Trade persistence exists",
    );

    for (const source of ["countTradesForAccount", "marketsUsedByAccount"]) {
      assert.ok(
        repo.includes(source),
        `getAccountUsage should read ${source} now that trades exist`,
      );
    }
  });
});

/**
 * The other half of the guarantee: prove the protections actually bite the moment usage
 * reports anything. A tripwire that fires is only useful if what it protects works.
 */
function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: "acc-1",
    name: "25K Evaluation #1",
    category: "prop",
    markets: ["stocks", "options"],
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

describe("what the tripwire protects", () => {
  const withTrades: AccountUsage = { tradeCount: 7, marketsInUse: ["options"] };

  it("today: nothing is refused, because nothing has been traded", () => {
    assert.equal(hasTrades(UNUSED), false);
    assert.deepEqual(checkDeletable({ dependentAccounts: [], ownedRecordCount: 0 }), {
      ok: true,
    });
    const existing = account();
    const draft = draftFrom(existing, { currency: "JPY", markets: ["stocks"] });
    assert.equal(checkAccountEdit(existing, draft, UNUSED).ok, true);
  });

  it("the instant tradeCount is non-zero, deletion refuses", () => {
    const check = checkDeletable({
      dependentAccounts: [],
      ownedRecordCount: withTrades.tradeCount,
    });
    assert.equal(check.ok, false);
    if (check.ok) return;
    assert.equal(check.reason, "has-records");
    assert.match(describeDeletionRefusal(check) ?? "", /7 records/);
    assert.match(describeDeletionRefusal(check) ?? "", /Archive it instead/);
  });

  it("the instant tradeCount is non-zero, the identity fields freeze", () => {
    const existing = account();
    const draft = draftFrom(existing, {
      currency: "JPY",
      timezone: "Europe/London",
      dayBoundaryMinutes: 1020,
      category: "cash",
      phase: null,
      capitalKind: "cash",
    });

    const check = checkAccountEdit(existing, draft, withTrades);
    assert.equal(check.ok, false);

    const frozen = check.refusals
      .filter((r) => r.kind === "frozen-field")
      .map((r) => (r.kind === "frozen-field" ? r.field : ""))
      .sort();

    assert.deepEqual(frozen, [
      "category",
      "currency",
      "dayBoundaryMinutes",
      "timezone",
    ]);
  });

  it("the instant a market is in use, removing it refuses", () => {
    const existing = account();
    const draft = draftFrom(existing, { markets: ["stocks"] });

    const check = checkAccountEdit(existing, draft, withTrades);
    assert.equal(check.ok, false);
    assert.ok(
      check.refusals.some((r) => r.kind === "market-in-use" && r.market === "options"),
      "removing a traded market must be refused",
    );
  });

  it("adding a market stays allowed even with trades", () => {
    const existing = account();
    const draft = draftFrom(existing, { markets: ["stocks", "options", "crypto"] });
    assert.equal(checkAccountEdit(existing, draft, withTrades).ok, true);
  });
});
