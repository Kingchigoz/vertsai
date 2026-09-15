import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  attributableSetup,
  setupProvenance,
  storedSetupContext,
  UNKNOWN_SETUP,
} from "../lib/trading/review.ts";

/*
 * What an adherence answer was about.
 *
 * A trade can be reassigned long after it was reviewed. Without provenance, a "Yes" given
 * about Setup A silently becomes evidence that Setup B was followed — a claim the trader
 * never made about a setup they had not chosen. These are the five states that prevent it.
 */

const link = (setupId: string, revision: number, associatedAt: string | null) => ({
  setup: { setupId, revision, associatedAt },
});
const noSetup = { setup: null };

/*
 * Built from a document rather than from a typed object, so every case below goes through
 * the same parse a stored review does. A test that hand-assembles the parsed shape would
 * pass while the parser that produces it in production was wrong.
 */
const review = (document: Record<string, unknown> = {}) => ({
  context: storedSetupContext(document),
  updatedAt:
    typeof document.updatedAt === "string" ? document.updatedAt : "2026-03-10T12:00:00Z",
});

describe("what an adherence answer was about", () => {
  it("is confirmed when the trade still names the setup it was reviewed against", () => {
    const provenance = setupProvenance(
      review({ reviewedSetup: { setupId: "setup-a", revision: 3 } }),
      link("setup-a", 3, "2026-03-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "confirmed");
    assert.equal(attributableSetup(provenance)?.setupId, "setup-a");
  });

  /*
   * Codex's case, and the reason the field exists. The answer keeps belonging to the
   * setup it was about; the setup the trade now names gets nothing.
   */
  it("belongs to the old setup after a reassignment, never the new one", () => {
    const provenance = setupProvenance(
      review({ reviewedSetup: { setupId: "setup-a", revision: 3 } }),
      link("setup-b", 1, "2026-06-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "superseded");
    assert.equal(attributableSetup(provenance)?.setupId, "setup-a");
    assert.notEqual(attributableSetup(provenance)?.setupId, "setup-b");
  });

  it("keeps the revision the answer was given against", () => {
    const provenance = setupProvenance(
      review({ reviewedSetup: { setupId: "setup-a", revision: 3 } }),
      // The setup itself has since been edited; the trade's link moved with it.
      link("setup-a", 9, "2026-03-01T00:00:00Z"),
    );
    assert.equal(attributableSetup(provenance)?.revision, 3);
  });

  /* The trader was asked "did you follow your plan?" — a recorded answer, not a gap. */
  it("is planned when the review recorded no setup", () => {
    const provenance = setupProvenance(review({ reviewedSetup: null }), noSetup);
    assert.equal(provenance.kind, "planned");
    assert.equal(attributableSetup(provenance), null);
  });

  it("attributes nothing when a setup is attached after a plan answer", () => {
    // The sharpest drift: an answer about an unwritten plan must never become evidence
    // for a setup the trade acquired later.
    const provenance = setupProvenance(
      review({ reviewedSetup: null }),
      link("setup-b", 1, "2026-06-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "planned");
    assert.equal(attributableSetup(provenance), null);
  });
});

describe("reviews written before provenance was recorded", () => {
  /*
   * The only fallback, and it is sound: the review form draws its question from the
   * trade's setup at render time, so a review saved at or after the current association
   * was necessarily answered about that setup.
   */
  it("infers the setup when the review cannot predate the link", () => {
    const provenance = setupProvenance(
      review({ updatedAt: "2026-03-10T12:00:00Z" }),
      link("setup-a", 3, "2026-03-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "inferred");
    assert.equal(attributableSetup(provenance)?.setupId, "setup-a");
  });

  it("refuses to infer when the link was made after the review", () => {
    const provenance = setupProvenance(
      review({ updatedAt: "2026-03-10T12:00:00Z" }),
      link("setup-a", 3, "2026-06-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "unknown");
    assert.equal(attributableSetup(provenance), null);
  });

  it("treats the boundary as inferable, since the question was already drawn", () => {
    const at = "2026-03-10T12:00:00Z";
    assert.equal(setupProvenance(review({ updatedAt: at }), link("setup-a", 3, at)).kind, "inferred");
  });

  it("refuses to infer anything for a trade with no setup", () => {
    const provenance = setupProvenance(review(), noSetup);
    assert.equal(provenance.kind, "unknown");
    assert.equal(attributableSetup(provenance), null);
  });

  /* An absent field is missing history; null is a recorded answer. Never the same. */
  it("never treats an absent field as a recorded answer about no setup", () => {
    assert.equal(setupProvenance(review(), noSetup).kind, "unknown");
    assert.equal(setupProvenance(review({ reviewedSetup: null }), noSetup).kind, "planned");
  });
});

/*
 * A stored value that cannot be read is a fourth state, and the one with teeth. Silently
 * reading it as null would have Vertsai assert the trader answered about having no setup
 * — a specific historical claim, manufactured out of corruption.
 */
describe("a reviewedSetup that cannot be read", () => {
  const unreadable = [
    ["a setup id that is not a string", { reviewedSetup: { setupId: 7, revision: 3 } }],
    ["an empty setup id", { reviewedSetup: { setupId: "", revision: 3 } }],
    ["a missing revision", { reviewedSetup: { setupId: "setup-a" } }],
    ["a fractional revision", { reviewedSetup: { setupId: "setup-a", revision: 1.5 } }],
    ["a revision beyond safe integers", { reviewedSetup: { setupId: "setup-a", revision: 2 ** 53 } }],
    ["a string where an object belongs", { reviewedSetup: "setup-a" }],
    ["an array where an object belongs", { reviewedSetup: [{ setupId: "setup-a", revision: 3 }] }],
    ["a number", { reviewedSetup: 3 }],

    /*
     * Revisions count upward from one. A zero or a negative names a definition that has
     * never existed — not a weaker claim about which rules were followed, but no claim.
     */
    ["revision zero", { reviewedSetup: { setupId: "setup-a", revision: 0 } }],
    ["a negative revision", { reviewedSetup: { setupId: "setup-a", revision: -1 } }],
    ["a revision that is a numeric string", { reviewedSetup: { setupId: "setup-a", revision: "3" } }],
    ["a NaN revision", { reviewedSetup: { setupId: "setup-a", revision: Number.NaN } }],

    /* Ids that could never have addressed a setup document under the canonical rule. */
    ["a whitespace setup id", { reviewedSetup: { setupId: "   ", revision: 3 } }],
    ["a setup id with a path separator", { reviewedSetup: { setupId: "a/b", revision: 3 } }],
    ["a setup id with a dot segment", { reviewedSetup: { setupId: "..", revision: 3 } }],
    ["a setup id past the length limit", { reviewedSetup: { setupId: "a".repeat(65), revision: 3 } }],
  ] as const;

  for (const [description, document] of unreadable) {
    it(`is unreadable, never a recorded plan answer — ${description}`, () => {
      assert.equal(storedSetupContext(document).state, "unreadable");
      assert.notEqual(storedSetupContext(document).state, "none");
    });
  }

  it("is attributed to nothing at all", () => {
    const provenance = setupProvenance(
      review({ reviewedSetup: { setupId: 7, revision: 3 } }),
      link("setup-b", 1, "2026-01-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "unknown");
    assert.equal(attributableSetup(provenance), null);
  });

  /*
   * Not inferred either. An absent field is missing history and the trade's own link is
   * the best evidence available; an unreadable field is a value that exists and cannot be
   * trusted, which is a reason for less confidence rather than the same amount.
   */
  it("is not quietly inferred from the trade the way an absent field is", () => {
    const linked = link("setup-a", 3, "2026-03-01T00:00:00Z");
    assert.equal(setupProvenance(review(), linked).kind, "inferred");
    assert.equal(setupProvenance(review({ reviewedSetup: "junk" }), linked).kind, "unknown");
  });

  /* The positive case, so the rule above is a rule and not a refusal of everything. */
  it("accepts a real setup id at a real revision", () => {
    for (const setupId of ["setup-a", "S", "a_b-c", "a".repeat(64)]) {
      for (const revision of [1, 2, 9_999, Number.MAX_SAFE_INTEGER]) {
        const context = storedSetupContext({ reviewedSetup: { setupId, revision } });
        assert.equal(context.state, "setup", `${setupId} @ ${revision}`);
      }
    }

    const provenance = setupProvenance(
      review({ reviewedSetup: { setupId: "setup-a", revision: 1 } }),
      link("setup-a", 1, "2026-03-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "confirmed");
    assert.deepEqual({ ...attributableSetup(provenance)! }, { setupId: "setup-a", revision: 1 });
  });

  it("distinguishes all five stored states", () => {
    assert.equal(storedSetupContext({}).state, "absent");
    assert.equal(storedSetupContext({ reviewedSetup: null }).state, "none");
    assert.equal(
      storedSetupContext({ reviewedSetup: { setupId: "setup-a", revision: 3 } }).state,
      "setup",
    );
    assert.equal(storedSetupContext({ reviewedSetup: UNKNOWN_SETUP }).state, "unknown");
    assert.equal(storedSetupContext({ reviewedSetup: {} }).state, "unreadable");
  });
});

/*
 * ─── Recorded uncertainty ──────────────────────────────────────────────────────────
 *
 * Absent means nobody ever looked, and that is the only state the inference below may
 * act on. A review that looked and came back empty records so, permanently — repairing
 * the trade afterwards proves what its setup is now and nothing about what the trader
 * was answering about then.
 */
describe("provenance recorded as not knowable", () => {
  const linked = link("setup-a", 3, "2026-03-01T00:00:00Z");

  it("is never inferred from the trade, however old the link is", () => {
    const provenance = setupProvenance(review({ reviewedSetup: UNKNOWN_SETUP }), linked);
    assert.equal(provenance.kind, "unknown");
    assert.equal(attributableSetup(provenance), null);
  });

  /* The distinction, side by side: same trade, same timestamps, different history. */
  it("diverges from a legacy review on exactly this point", () => {
    assert.equal(setupProvenance(review(), linked).kind, "inferred", "nobody ever looked");
    assert.equal(
      setupProvenance(review({ reviewedSetup: UNKNOWN_SETUP }), linked).kind,
      "unknown",
      "somebody looked, and could not tell",
    );
  });

  it("is not a recorded answer about having had no setup", () => {
    assert.equal(setupProvenance(review({ reviewedSetup: UNKNOWN_SETUP }), linked).kind, "unknown");
    assert.equal(setupProvenance(review({ reviewedSetup: null }), linked).kind, "planned");
  });

  /* An unrecognised value lands on the safe side without having to know the sentinel. */
  it("leaves the unsafe direction closed for a value nobody recognises", () => {
    for (const stored of ["maybe", "UNKNOWN", "", 0, false]) {
      const provenance = setupProvenance(review({ reviewedSetup: stored }), linked);
      assert.equal(provenance.kind, "unknown", JSON.stringify(stored));
      assert.equal(attributableSetup(provenance), null);
    }
  });
});

/*
 * A setup's rules can be edited after a trade was reviewed against them. The answer was
 * about the revision in force at the time, and today's revision is a different set of
 * rules wearing the same name.
 */
describe("when the setup itself has moved on", () => {
  const reviewedAgainst = { reviewedSetup: { setupId: "setup-a", revision: 3 } };

  it("is confirmed only when the revision matches too", () => {
    const provenance = setupProvenance(
      review(reviewedAgainst),
      link("setup-a", 3, "2026-03-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "confirmed");
  });

  it("is superseded when the same setup has been revised since", () => {
    const provenance = setupProvenance(
      review(reviewedAgainst),
      link("setup-a", 4, "2026-03-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "superseded", "same id, different rules");
  });

  it("still attributes the answer to the revision it was given against", () => {
    const provenance = setupProvenance(
      review(reviewedAgainst),
      link("setup-a", 9, "2026-03-01T00:00:00Z"),
    );
    assert.deepEqual(
      { ...attributableSetup(provenance)! },
      { setupId: "setup-a", revision: 3 },
      "never revision 9",
    );
  });
});

/* Inference orders two instants. Where there are not two instants, there is no order. */
describe("inference needs two real instants", () => {
  it("refuses a link whose association time is unusable", () => {
    assert.equal(setupProvenance(review(), link("setup-a", 3, "yesterday")).kind, "unknown");
    assert.equal(setupProvenance(review(), link("setup-a", 3, null)).kind, "unknown");
  });

  /*
   * These are the ones a lenient parse lets through. A bare date is midnight in some zone
   * nobody named, and a wall-clock time with no offset is whatever the server's own zone
   * happens to be — both parse, and neither identifies a moment. Inferring which setup a
   * trader was answering about from a comparison against one of those is a guess wearing
   * a timestamp's clothes.
   */
  it("refuses a timestamp that parses but does not identify a moment", () => {
    const ambiguous = ["2026-03-10", "2026-03-10T12:00", "2026-03-10T12:00:00", "March 10, 2026"];

    for (const at of ambiguous) {
      assert.equal(
        setupProvenance(review(), link("setup-a", 3, at)).kind,
        "unknown",
        `link associated at ${at}`,
      );
      assert.equal(
        setupProvenance(review({ updatedAt: at }), link("setup-a", 3, "2026-03-01T00:00:00Z")).kind,
        "unknown",
        `review updated at ${at}`,
      );
    }
  });

  it("refuses a review whose own timestamp is unusable", () => {
    const provenance = setupProvenance(
      { context: storedSetupContext({}), updatedAt: null },
      link("setup-a", 3, "2026-03-01T00:00:00Z"),
    );
    assert.equal(provenance.kind, "unknown");
  });

  /*
   * An exact instant may carry an explicit offset. +05:00 sorts after Z as text while
   * happening five hours earlier, so comparing these as strings inverts the ordering.
   */
  it("compares instants rather than the text they are written in", () => {
    const provenance = setupProvenance(
      review({ updatedAt: "2026-03-10T09:00:00Z" }),
      link("setup-a", 3, "2026-03-10T12:00:00+05:00"),
    );
    assert.equal(provenance.kind, "inferred", "07:00Z precedes 09:00Z");
  });
});
