import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ADHERENCE_VALUES,
  EXECUTION_VALUES,
  MAX_REVIEW_TEXT,
  NO_FACTORS,
  REVIEW_FACTORS,
  adherenceQuestion,
  adherenceSummaryLabel,
  emptyReviewInput,
  isReviewFactor,
  orderFactors,
  reviewToInput,
  toggleFactor,
  validateReviewInput,
  type ReviewFactor,
  type ReviewInput,
  type TradeReview,
} from "../lib/trading/review.ts";

const answered = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  ...emptyReviewInput(),
  adherence: "partly",
  execution: "poor",
  ...over,
});

/* ──────────────────────────────────────────────────────────── the wording ───── */

describe("which question the trader is asked", () => {
  it("asks about the setup only when there is one", () => {
    assert.equal(adherenceQuestion(true), "Did you follow your setup?");
    assert.equal(adherenceQuestion(false), "Did you follow your plan?");
    assert.equal(adherenceSummaryLabel(true), "Setup followed");
    assert.equal(adherenceSummaryLabel(false), "Plan followed");
  });
});

/* ───────────────────────────────────────────────────────────────── factors ───── */

describe("choosing what affected a trade", () => {
  it("allows several at once", () => {
    let chosen: ReviewFactor[] = [];
    chosen = toggleFactor(chosen, "hesitation");
    chosen = toggleFactor(chosen, "late-entry");
    chosen = toggleFactor(chosen, "fear");
    assert.deepEqual(chosen, ["hesitation", "fear", "late-entry"]);
  });

  /*
   * "None" is not a fourteenth observation; it is the assertion that there were no
   * others. A record saying "None · Hesitation" contradicts itself, and every later
   * count of either would be counting a contradiction.
   */
  it("clears everything else when None is chosen", () => {
    const chosen = toggleFactor(["hesitation", "fear", "late-entry"], NO_FACTORS);
    assert.deepEqual(chosen, [NO_FACTORS]);
  });

  it("clears None when anything else is chosen", () => {
    const chosen = toggleFactor([NO_FACTORS], "revenge");
    assert.deepEqual(chosen, ["revenge"]);
    assert.equal(chosen.includes(NO_FACTORS), false);
  });

  it("still un-chooses a factor that was already chosen", () => {
    assert.deepEqual(toggleFactor(["hesitation", "fear"], "fear"), ["hesitation"]);
    assert.deepEqual(toggleFactor([NO_FACTORS], NO_FACTORS), []);
  });

  it("stores them in one stable order, so two equal reviews are equal arrays", () => {
    assert.deepEqual(
      orderFactors(["late-exit", "fomo", "hesitation"]),
      orderFactors(["hesitation", "late-exit", "fomo"]),
    );
    assert.deepEqual(orderFactors(["fomo", "fomo"]), ["fomo"], "and deduplicated");
  });

  it("knows only the factors Vertsai offers", () => {
    for (const factor of REVIEW_FACTORS) assert.ok(isReviewFactor(factor.id), factor.id);
    for (const junk of [
      "greed",
      "",
      "HESITATION",
      "none ",
      "constructor",
      "toString",
      "__proto__",
      7,
      null,
      {},
    ]) {
      assert.equal(isReviewFactor(junk), false, String(junk));
    }
  });
});

/* ────────────────────────────────────────────────────────────── validation ───── */

describe("what the server will accept", () => {
  it("requires both choices and nothing else", () => {
    const result = validateReviewInput(answered());
    assert.ok(result.ok);
    assert.equal(result.draft.adherence, "partly");
    assert.equal(result.draft.execution, "poor");
    assert.deepEqual(result.draft.factors, []);
    // The three reflections are optional: a review that names a factor already counts.
    assert.deepEqual(
      [result.draft.wentWell, result.draft.differently, result.draft.mindset],
      [null, null, null],
    );
  });

  it("refuses a review that says nothing about adherence or execution", () => {
    for (const missing of [{ adherence: "" }, { execution: "" }, { adherence: "maybe" }]) {
      const result = validateReviewInput(answered(missing as Partial<ReviewInput>));
      assert.equal(result.ok, false, JSON.stringify(missing));
    }
  });

  it("accepts every value it offers and no others", () => {
    for (const adherence of ADHERENCE_VALUES) {
      assert.ok(validateReviewInput(answered({ adherence })).ok, adherence);
    }
    for (const execution of EXECUTION_VALUES) {
      assert.ok(validateReviewInput(answered({ execution })).ok, execution);
    }
  });

  /* Silently dropping it would leave the trader's record and their screen disagreeing. */
  it("refuses an unknown factor rather than storing junk", () => {
    const result = validateReviewInput(answered({ factors: ["hesitation", "greed"] }));
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.factors);
  });

  it("refuses None sitting beside another factor", () => {
    const result = validateReviewInput(answered({ factors: [NO_FACTORS, "fear"] }));
    assert.equal(result.ok, false);
    assert.match(!result.ok ? result.errors.factors! : "", /None means nothing else/);
  });

  it("accepts None on its own", () => {
    const result = validateReviewInput(answered({ factors: [NO_FACTORS] }));
    assert.ok(result.ok);
    assert.deepEqual(result.draft.factors, [NO_FACTORS]);
  });

  it("trims the reflections and stores an emptied one as nothing", () => {
    const result = validateReviewInput(
      answered({ wentWell: "  Respected my stop.  ", differently: "   ", mindset: "" }),
    );
    assert.ok(result.ok);
    assert.equal(result.draft.wentWell, "Respected my stop.");
    assert.equal(result.draft.differently, null, "clearing a box removes the answer");
    assert.equal(result.draft.mindset, null);
  });

  it("holds the reflections to a limit, and says which one", () => {
    const tooLong = "x".repeat(MAX_REVIEW_TEXT + 1);
    for (const field of ["wentWell", "differently", "mindset"] as const) {
      const result = validateReviewInput(answered({ [field]: tooLong }));
      assert.equal(result.ok, false, field);
      assert.ok(!result.ok && result.errors[field], field);
    }
    assert.ok(validateReviewInput(answered({ mindset: "x".repeat(MAX_REVIEW_TEXT) })).ok);
  });

  it("refuses values that are not text at all", () => {
    const result = validateReviewInput(answered({ wentWell: 7 as unknown as string }));
    assert.equal(result.ok, false);
  });

  it("refuses malformed action payloads without throwing", () => {
    for (const malformed of [null, undefined, [], "review", 7]) {
      const result = validateReviewInput(malformed);
      assert.equal(result.ok, false, String(malformed));
    }
  });

  it("applies the text limit to the normalized value it stores", () => {
    const result = validateReviewInput(
      answered({ wentWell: `  ${"x".repeat(MAX_REVIEW_TEXT)}  ` }),
    );
    assert.ok(result.ok);
    assert.equal(result.draft.wentWell, "x".repeat(MAX_REVIEW_TEXT));
  });
});

/* ──────────────────────────────────────────────────────────── round trip ───── */

describe("editing an existing review", () => {
  const stored: TradeReview = {
    tradeId: "trade-1",
    revision: 3,
    setupContext: { state: "setup", setup: { setupId: "setup-1", revision: 2 } },
    adherence: "yes",
    execution: "clean",
    factors: ["hesitation", "late-entry"],
    wentWell: "Waited for confirmation.",
    differently: null,
    mindset: "Tired.",
    createdAt: "2026-09-14T18:00:00Z",
    updatedAt: "2026-09-15T09:00:00Z",
  };

  it("comes back into the form exactly as it was saved", () => {
    const input = reviewToInput(stored);
    assert.equal(input.adherence, "yes");
    assert.equal(input.execution, "clean");
    assert.deepEqual(input.factors, ["hesitation", "late-entry"]);
    assert.equal(input.wentWell, "Waited for confirmation.");
    assert.equal(input.differently, "", "an unanswered reflection is an empty box");
    assert.equal(input.mindset, "Tired.");
  });

  it("survives the round trip unchanged", () => {
    const result = validateReviewInput(reviewToInput(stored));
    assert.ok(result.ok);
    assert.deepEqual(result.draft, {
      adherence: stored.adherence,
      execution: stored.execution,
      factors: stored.factors,
      wentWell: stored.wentWell,
      differently: stored.differently,
      mindset: stored.mindset,
    });
  });

  it("lets an optional reflection be cleared", () => {
    const result = validateReviewInput({ ...reviewToInput(stored), mindset: "" });
    assert.ok(result.ok);
    assert.equal(result.draft.mindset, null);
  });
});
