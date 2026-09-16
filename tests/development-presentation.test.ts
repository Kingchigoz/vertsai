import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  activeView,
  emptyView,
  endedView,
  header,
  factorChoices,
  measureChoices,
  measureConsequence,
  measureFromForm,
  measureWords,
  panelView,
  scopePhrase,
  startedOn,
  type ActiveView,
} from "../lib/trading/development-presentation.ts";
import {
  DEVELOPMENT_EVIDENCE,
  MEASURABLE_FACTORS,
  readDevelopment,
  type Baseline,
  type Development,
  type DevelopmentCounters,
  type Measure,
} from "../lib/trading/development.ts";

/*
 * Phase 5B — what Development says, checked without a browser.
 *
 * The sentences are the product. Development's whole risk is tone, and the distance between
 * handing a trader their own record and grading them is a matter of wording that no component
 * tree can enforce. So every state is assembled here and read back as text.
 *
 * Three things are under test. That a refusal has nothing to render rather than something to
 * withhold. That exactly one reason leads, and that a permanent obstacle outranks a temporary
 * one. And that no state, anywhere, produces money, a score, a percentage of a person being
 * finished, or a verdict about them.
 */

const window = (over: Record<string, unknown> = {}) => ({
  tradesRead: 70,
  reviewsRead: 60,
  truncated: false,
  oldestTradingDay: "2026-01-02",
  newestTradingDay: "2026-09-19",
  boundaries: [{ accountId: "account-1", boundaryDay: "2026-09-20" }],
  ...over,
});

const measured = (over: Record<string, unknown> = {}): Baseline =>
  ({ state: "measured", hits: 24, of: 60, window: window(), capturedAt: "2026-09-20T12:00:00.000Z", ...over }) as Baseline;

const counters = (over: Partial<DevelopmentCounters> = {}): DevelopmentCounters => ({
  generation: "g", seq: 40, reviewsSince: 40, hitsSince: 4, stale: false, ...over,
});

const HESITATION: Measure = { kind: "factor", factor: "hesitation" };

function development(over: Partial<Development> = {}): Development {
  return {
    id: "d1",
    title: "Stop hesitating on qualified setups",
    origin: { kind: "declared" },
    measure: HESITATION,
    scope: { kind: "all" },
    startedAt: "2026-09-20T12:00:00.000Z",
    baseline: measured(),
    counters: counters(),
    state: "active",
    closedAt: null,
    closingNote: null,
    revision: 1,
    createdAt: "2026-09-20T12:00:00.000Z",
    updatedAt: "2026-09-20T12:00:00.000Z",
    ...over,
  };
}

/** The view a page would actually be handed, built the way the route builds it. */
function view(over: Partial<Development> = {}, accountName: string | null = null): ActiveView {
  const record = development(over);
  return activeView(record, readDevelopment(record), accountName);
}

/** Every string a state would put on screen, for sweeping. */
function words(value: unknown): string {
  return JSON.stringify(value);
}

/* ──────────────────────────────────────────────────────────────── the header ───── */

describe("what the page says a Development is", () => {
  it("keeps the trader's own words untouched", () => {
    const head = header(development({ title: "  " + "x".repeat(10) }), null);
    assert.equal(head.title, "  " + "x".repeat(10), "the title is theirs, not ours to tidy");
  });

  /*
   * A date, not an elapsed count. A trading day is only definable against an account, and a
   * Development spanning accounts has no single answer — inventing one would be the kind of
   * small untruth this product does not tell.
   */
  it("states the day it began rather than how long ago that was", () => {
    assert.equal(startedOn("2026-09-20T12:00:00.000Z"), "20 September 2026");
    assert.equal(startedOn("2026-03-01T23:30:00.000Z"), "1 March 2026");
    assert.equal(startedOn("not-a-date"), "");
    assert.doesNotMatch(words(view().header), /ago|elapsed|day \d+|streak/i);
  });

  it("says where they are practising, and never in money", () => {
    assert.equal(scopePhrase({ kind: "all" }, null), "across all your trading");
    assert.equal(scopePhrase({ kind: "account", accountId: "a" }, "Evaluation #2"), "in Evaluation #2");
    assert.equal(
      scopePhrase({ kind: "account", accountId: "a" }, null),
      "in an account you no longer have",
      "a deleted account is a phrase, not a failure",
    );
  });

  it("names the measure in the words a review already uses", () => {
    assert.equal(measureWords(HESITATION).name, "How often you note Hesitation");
    assert.equal(measureWords({ kind: "adherence" }).name, "How often you followed your plan");
    assert.equal(measureWords({ kind: "execution" }).name, "How often your execution was clean");
  });

  /*
   * The shape of the question, not a menu. A review asks three things; the third has a
   * vocabulary of thirteen. Offering all sixteen as siblings is what made the first trader
   * to use this ask whether it was multiple choice.
   */
  it("asks one question with four answers, not sixteen", () => {
    const choices = measureChoices();
    assert.equal(choices.length, 4);
    assert.deepEqual(
      choices.map((choice) => choice.value),
      ["adherence", "execution", "factor", "none"],
    );
    assert.equal(
      choices.filter((choice) => choice.picksFactor).length,
      1,
      "the vocabulary lives inside the option it belongs to",
    );
  });

  it("gives every answer a meaning, including the one that counts nothing", () => {
    for (const choice of measureChoices()) {
      assert.ok(choice.meaning.length > 0, choice.value);
    }
    const mine = measureChoices().at(-1)!;
    assert.match(mine.name, /mine to judge/);
    assert.doesNotMatch(mine.name + mine.meaning, /skip|none of|no measure|not supported/i);
  });

  it("offers the review's own vocabulary, and never None", () => {
    const words = factorChoices(MEASURABLE_FACTORS);
    assert.equal(words.length, MEASURABLE_FACTORS.length);
    assert.equal(words.some((word) => /^none$/i.test(word.label)), false);
  });

  it("assembles a measure from the two fields the form uses", () => {
    assert.deepEqual(measureFromForm("adherence", "hesitation"), { kind: "adherence" });
    assert.deepEqual(measureFromForm("factor", "fomo"), { kind: "factor", factor: "fomo" });
    assert.equal(measureFromForm("none", "hesitation"), null, "the explicit do-not-count-this");
    assert.equal(measureFromForm("", ""), null);
  });

  /*
   * A sentence has one subject, which is what settles "is this multiple choice?" without a
   * word of instruction — and it is where the loop gets named at the only moment it is the
   * next thing on the trader's mind.
   */
  it("says what will happen, in one sentence, before it is chosen", () => {
    const counted = measureConsequence({ kind: "factor", factor: "hesitation" });
    assert.match(counted, /From today/);
    assert.match(counted, /how often you note Hesitation/);
    assert.match(counted, /trades you review/);
    assert.match(counted, /before today/);

    const mine = measureConsequence(null);
    assert.match(mine, /yours to judge/);
    assert.match(mine, /Nothing gets counted/);
    assert.doesNotMatch(mine, /cannot|unable|unsupported|sorry/i);
  });
});

/* ───────────────────────────────────────────────────────────── one reason ───── */

describe("what the page says about the evidence", () => {
  it("states both rates with their own denominators when the record supports it", () => {
    const shown = view();
    assert.equal(shown.standing.kind, "moved");
    if (shown.standing.kind !== "moved") return;

    assert.equal(
      shown.standing.statement,
      "You noted Hesitation on 40% of the 60 reviews before you started, and on 10% of the 40 since.",
    );
    assert.equal(shown.standing.separation, "30 points apart, against a floor of 10.");
    assert.equal(shown.standing.intent, "You were working toward less of it.");
    assert.equal(shown.boundary.before!.basis, "24 of 60 reviews");
    assert.equal(shown.boundary.since!.basis, "4 of 40 reviews");
  });

  it("uses the right verb for each measure", () => {
    const adherence = view({ measure: { kind: "adherence" }, counters: counters({ hitsSince: 32 }) });
    assert.match(words(adherence.standing), /followed your plan on/);

    const execution = view({ measure: { kind: "execution" }, counters: counters({ hitsSince: 32 }) });
    assert.match(words(execution.standing), /executed cleanly on/);
  });

  /*
   * Forward motion, and the only state that has any. A trader waiting out the floor should
   * see the wait shrinking rather than a sentence that reads the same every visit.
   */
  it("counts the wait when waiting is what stands in the way", () => {
    const shown = view({ counters: counters({ reviewsSince: 7, hitsSince: 1 }) });
    assert.equal(shown.standing.kind, "waiting");
    if (shown.standing.kind !== "waiting") return;

    assert.equal(shown.standing.have, 7);
    assert.equal(shown.standing.needs, DEVELOPMENT_EVIDENCE.minSince);
    assert.ok(shown.standing.columns > 0);
    assert.equal(shown.boundary.before!.figure, "40%", "the frozen half still stands");
  });

  /* An empty denominator is a stretch that has not started producing, not a count of none. */
  it("says so plainly when nothing has been counted since yet", () => {
    const shown = view({ counters: counters({ reviewsSince: 0, hitsSince: 0 }) });
    assert.equal(shown.boundary.since!.figure, null, "never rendered as 0%");
    assert.equal(shown.boundary.since!.basis, "No reviews yet.");
    assert.equal(shown.boundary.before!.basis, "24 of 60 reviews", "the before is unaffected");
  });

  /*
   * The precedence rule, and the reason for it: telling a trader they are 7 of 20 toward a
   * comparison their baseline can never support would be true and useless.
   */
  it("names a permanent obstacle ahead of a temporary one", () => {
    const shown = view({
      baseline: { state: "insufficient", of: 4, window: window(), capturedAt: "2026-09-20T12:00:00.000Z" },
      counters: counters({ reviewsSince: 7, hitsSince: 1 }),
    });
    assert.equal(shown.standing.kind, "no-before");
    assert.match(words(shown.standing), /4 reviews/);
    assert.equal(shown.boundary.before, null, "there is no before half to draw");
    assert.equal(shown.boundary.since!.of, 7, "what has happened since still stands alone");
  });

  it("says plainly when there was no record to compare against at all", () => {
    const shown = view({ baseline: null });
    assert.equal(shown.standing.kind, "no-before");
    assert.equal(shown.provenance, null, "nothing to account for");
  });

  /* Not a failure. "Nothing has moved much" is an answer a trader came for. */
  it("treats too small a change as an answer rather than a refusal", () => {
    const shown = view({ counters: counters({ reviewsSince: 40, hitsSince: 15 }) });
    assert.equal(shown.standing.kind, "settled");
    if (shown.standing.kind !== "settled") return;

    assert.match(shown.standing.statement, /on 38% of the 40 since/);
    assert.match(shown.standing.body, /closer together/);
    assert.equal(shown.boundary.before!.figure, "40%", "both figures are still shown in full");
    assert.equal(shown.boundary.since!.figure, "38%");
  });

  it("says when two stretches cannot yet be weighed against each other", () => {
    const shown = view({ counters: counters({ reviewsSince: 400, hitsSince: 40 }) });
    assert.equal(shown.standing.kind, "settled");
    if (shown.standing.kind !== "settled") return;
    assert.match(shown.standing.body, /too different in size/);
  });
});

/* ─────────────────────────────────────────────────────────────── refusals ───── */

describe("what a refusal has to render", () => {
  /*
   * Withheld whole, not qualified. A figure derived from a count known to be wrong is not a
   * weaker claim than a right one — it is a number that looks exactly like evidence.
   */
  it("hands a recounting state no since figure at all", () => {
    const shown = view({ counters: counters({ stale: true }) });
    assert.equal(shown.standing.kind, "recounting");
    assert.equal(shown.boundary.since, null, "there is nothing here to render by mistake");
    assert.equal(shown.boundary.before!.figure, "40%", "the frozen half is still true");
    assert.doesNotMatch(words(shown), /10%|4 of 40/, "no trace of the untrusted count");
  });

  it("never reads as an error", () => {
    const shown = view({ counters: counters({ stale: true }) });
    assert.doesNotMatch(words(shown.standing), /error|failed|problem|wrong|broken|sorry/i);
  });

  it("hands an unmeasured Development no boundary and no provenance", () => {
    const shown = view({ measure: null, counters: null, baseline: null });
    assert.equal(shown.standing.kind, "unmeasured");
    assert.deepEqual(shown.boundary, { before: null, since: null });
    assert.equal(shown.provenance, null);
    assert.equal(shown.header.measure, null);
  });

  /*
   * The commitment is held with exactly the prominence a measured one gets, and what Vertsai
   * contributes is stated rather than apologised for. A proxy figure here is the whole trap.
   */
  it("says what it is doing instead, rather than what it cannot do", () => {
    const shown = view({ measure: null, counters: null, baseline: null });
    assert.equal(shown.standing.kind, "unmeasured");
    if (shown.standing.kind !== "unmeasured") return;

    assert.match(shown.standing.body, /20 September 2026/);
    assert.match(shown.standing.body, /across all your trading/);
    assert.doesNotMatch(words(shown.standing), /\d+%|cannot|unable|unfortunately|not supported/i);
  });
});

/* ────────────────────────────────────────────────────────────── provenance ───── */

describe("what the frozen half was drawn from", () => {
  it("accounts for the window and says it is frozen", () => {
    const shown = view();
    assert.ok(shown.provenance);
    assert.match(words(shown.provenance), /60 reviews across 70 trades/);
    assert.match(words(shown.provenance), /2026-01-02 to 2026-09-19/);
    assert.match(words(shown.provenance), /Frozen when you started/);
  });

  it("says when the window was bounded rather than implying a lifetime", () => {
    const shown = view({ baseline: measured({ window: window({ truncated: true }) }) });
    assert.match(words(shown.provenance), /went back further/);
  });

  it("states every floor the comparison has to clear", () => {
    const shown = view();
    assert.equal(shown.provenance!.floors.length, 4);
    assert.match(words(shown.provenance!.floors), /20 reviews/);
    assert.match(words(shown.provenance!.floors), /10 points/);
  });
});

/* ────────────────────────────────────────────────────────── the other screens ───── */

describe("nothing running, and what ended", () => {
  it("argues for one at a time rather than apologising for an empty page", () => {
    const empty = emptyView(true);
    assert.match(empty.headline, /One thing at a time/);
    assert.match(empty.apart, /Insights reads your record/);
    assert.equal(empty.withoutHistory, null);
  });

  it("tells a trader with no reviews that they can still start", () => {
    assert.match(emptyView(false).withoutHistory!, /still start something/);
    assert.match(emptyView(false).beforeNote, /up to the day you start/);
  });

  it("shows what they called it, how it ended and when — and no figures", () => {
    const ended = endedView(development({
      state: "completed", closedAt: "2026-11-02T09:00:00.000Z", closingNote: "Held it for six weeks.",
    }))!;
    assert.deepEqual(ended, {
      title: "Stop hesitating on qualified setups",
      ending: "Completed",
      meaning: "You worked on it and called it done.",
      endedOn: "2 November 2026",
      note: "Held it for six weeks.",
    });
    assert.doesNotMatch(words(ended), /%|\bof\b \d+|before|since/i);
  });

  /*
   * "Completed" and "Retired" are only distinguishable to somebody who remembers the wording
   * of two buttons. The record carries the claim, so a trader coming back a month later can
   * tell which of the two they chose.
   */
  it("says what each ending meant, not only which button was pressed", () => {
    const retired = endedView(development({ state: "retired", closedAt: "2026-11-02T09:00:00.000Z" }))!;
    assert.equal(retired.ending, "Retired");
    assert.equal(retired.meaning, "You stopped working on it without calling it done.");
    assert.doesNotMatch(words(retired), /abandon|fail|gave up|incomplete|unfinished/i);

    const completed = endedView(development({ state: "completed", closedAt: "2026-11-02T09:00:00.000Z" }))!;
    assert.notEqual(completed.meaning, retired.meaning, "the two are told apart");
  });

  it("has nothing to show for something still running", () => {
    assert.equal(endedView(development()), null);
  });
});

describe("what Home says", () => {
  it("invites rather than promises a proposal Vertsai cannot yet make", () => {
    const panel = panelView(null, null);
    assert.equal(panel.kind, "none");
    assert.doesNotMatch(words(panel), /Vertsai will propose|suggest|recommend/i);
  });

  it("carries one line and never the instrument", () => {
    const record = development();
    const panel = panelView(record, readDevelopment(record));
    assert.equal(panel.kind, "active");
    if (panel.kind !== "active") return;
    assert.equal(panel.title, record.title);
    assert.match(panel.line, /40% of 60 reviews before, and 10% of 40 reviews since/);
  });

  it("counts the wait rather than claiming anything", () => {
    const record = development({ counters: counters({ reviewsSince: 14, hitsSince: 2 }) });
    const panel = panelView(record, readDevelopment(record));
    assert.equal(panel.kind === "active" ? panel.line : "", "14 of 20 reviews since you started.");
  });

  it("says nothing numerical for an unmeasured Development", () => {
    const record = development({ measure: null, counters: null, baseline: null });
    const panel = panelView(record, readDevelopment(record));
    assert.equal(panel.kind === "active" ? panel.line : "", "Started 20 September 2026. Yours to judge.");
  });

  it("withholds the figures while the count is being rebuilt", () => {
    const record = development({ counters: counters({ stale: true }) });
    const panel = panelView(record, readDevelopment(record));
    assert.equal(panel.kind === "active" ? panel.line : "", "Counting again.");
  });
});

/* ─────────────────────────────────────────────────── what happens now ───── */

describe("what happens now", () => {
  /*
   * The question the first trader to use this had to ask out loud. Every word on the screen
   * was true and none of it named the loop the feature runs on — so the loop is now part of
   * every state that is still accumulating, in the trader's own vocabulary.
   */
  const loop = (standing: unknown) => {
    const said = words(standing);
    assert.match(said, /review/i, "names reviewing");
    assert.match(said, /from today|since you started/i, "names when it starts counting");
    assert.match(said, /"href":"\/app\/trades"/, "and offers a way to go and do it");
  };

  it("tells a just-started Development what moves it", () => {
    const shown = view({ counters: counters({ reviewsSince: 0, hitsSince: 0 }) });
    assert.equal(shown.standing.kind, "waiting");
    loop(shown.standing);
  });

  it("keeps saying it while the wait is still on", () => {
    const shown = view({ counters: counters({ reviewsSince: 7, hitsSince: 1 }) });
    assert.equal(shown.standing.kind, "waiting");
    loop(shown.standing);
  });

  it("says it to a Development that will never have a before, too", () => {
    const shown = view({
      baseline: null,
      counters: counters({ reviewsSince: 0, hitsSince: 0 }),
    });
    assert.equal(shown.standing.kind, "no-before");
    loop(shown.standing);
  });

  /* Enough for what? The floor is named rather than left as a bare refusal. */
  it("says what it is waiting for, not merely that it is waiting", () => {
    const shown = view({ counters: counters({ reviewsSince: 0, hitsSince: 0 }) });
    if (shown.standing.kind !== "waiting") return;
    assert.doesNotMatch(shown.standing.headline, /^Not enough/);
    assert.match(shown.standing.body, /20 reviews/);
    assert.match(
      shown.standing.beforeNote,
      /already recorded: 24 of 60 reviews/,
      "and what is already on the frozen side, so the wait is only half the picture",
    );
  });

  /*
   * The first thing a trader saw after committing used to be "There is no before to compare
   * against", which reads as a fault report. The fact is unchanged; the sentence now says
   * what their record will do rather than what it failed to be.
   */
  it("presents a missing before as a starting point, not a fault", () => {
    const shown = view({ baseline: null });
    if (shown.standing.kind !== "no-before") return;

    assert.doesNotMatch(shown.standing.headline, /no before|cannot|nothing to compare/i);
    assert.match(shown.standing.body, /Nothing is wrong/);
    assert.match(shown.standing.body, /stands on its own/);
    assert.doesNotMatch(words(shown.standing), /error|broken|failed|unavailable|sorry/i);
  });

  it("says how thin a thin record was, rather than only that it was thin", () => {
    const shown = view({
      baseline: { state: "insufficient", of: 4, window: window(), capturedAt: "2026-09-20T12:00:00.000Z" },
    });
    if (shown.standing.kind !== "no-before") return;
    assert.match(shown.standing.body, /4 reviews before today/);
  });

  /* Nothing invented: a page that explains the loop still shows no figure it does not have. */
  it("explains the loop without inventing a before", () => {
    const shown = view({ baseline: null, counters: counters({ reviewsSince: 0, hitsSince: 0 }) });
    assert.equal(shown.boundary.before, null);
    assert.equal(shown.provenance, null);
    assert.doesNotMatch(words(shown.boundary), /\d+%/);
  });

  /* An answered Development is not still being taught; the loop stops once it pays off. */
  it("stops explaining once there is something to say", () => {
    for (const shown of [view(), view({ counters: counters({ reviewsSince: 40, hitsSince: 15 }) })]) {
      assert.doesNotMatch(words(shown.standing), /"href":"\/app\/trades"/);
    }
  });
});

describe("after something ends", () => {
  /*
   * Ending used to drop the trader onto a screen identical to the one a brand-new account
   * sees, which reads as though what they just finished never happened — and left the most
   * useful fact of all, that the next one can begin, entirely unsaid.
   */
  it("acknowledges the ending and says the next one can begin", () => {
    const after = emptyView(true, true);
    assert.ok(after.justEnded);
    assert.match(after.justEnded!, /closed and kept/);
    assert.match(after.justEnded!, /whenever you are ready/);
  });

  it("says nothing of the sort to somebody who has never started one", () => {
    assert.equal(emptyView(true).justEnded, null);
    assert.equal(emptyView(false).justEnded, null);
  });

  it("does not turn the acknowledgement into praise or commiseration", () => {
    assert.doesNotMatch(
      emptyView(true, true).justEnded!,
      /well done|congratulations|good work|shame|unfortunately|failed/i,
    );
  });
});

/* ──────────────────────────────────────────────────── the line that holds ───── */

describe("what Development will never say", () => {
  /** Every state the page can be in, swept together rather than one assertion at a time. */
  const everyState = () => [
    view(),
    view({ counters: counters({ reviewsSince: 7, hitsSince: 1 }) }),
    view({ counters: counters({ reviewsSince: 40, hitsSince: 15 }) }),
    view({ counters: counters({ reviewsSince: 400, hitsSince: 40 }) }),
    view({ counters: counters({ stale: true }) }),
    view({ measure: null, counters: null, baseline: null }),
    view({ baseline: null }),
    view({ baseline: { state: "insufficient", of: 4, window: window(), capturedAt: "2026-09-20T12:00:00.000Z" } }),
    view({}, "Evaluation #2"),
    view({ counters: counters({ reviewsSince: 0, hitsSince: 0 }) }),
    view({ baseline: null, counters: counters({ reviewsSince: 0, hitsSince: 0 }) }),
    emptyView(true),
    emptyView(false),
    emptyView(true, true),
    measureChoices(),
    measureConsequence(null),
    measureConsequence({ kind: "factor", factor: "hesitation" }),
    panelView(null, null),
    panelView(development(), readDevelopment(development())),
  ];

  it("names no money, in any state", () => {
    for (const state of everyState()) {
      assert.doesNotMatch(
        words(state),
        /\$|£|€|P&L|pnl|profit|loss\b|win rate|currency|balance|dollar/i,
        words(state).slice(0, 120),
      );
    }
  });

  /*
   * A change in a behavioural rate is not a fraction of a trader being finished, and there is
   * no figure in Phase 5A that could honestly be one.
   */
  it("offers no score, no grade and no percentage of being finished", () => {
    for (const state of everyState()) {
      assert.doesNotMatch(
        words(state),
        /score|grade|rank|complete[d]? \d|progress bar|streak|\bgoal\b|target|badge|level up/i,
        words(state).slice(0, 120),
      );
    }
  });

  it("passes no verdict on the trader", () => {
    for (const state of everyState()) {
      assert.doesNotMatch(
        words(state),
        /improved|you have improved|fixed|cured|better now|well done|congratulations|on track|good job|worse/i,
        words(state).slice(0, 120),
      );
    }
  });

  it("speaks no internal vocabulary", () => {
    for (const state of everyState()) {
      assert.doesNotMatch(
        words(state),
        /counter|generation|sequence|rebuild|baseline capture|firestore|scope kind|veto|delta|measure binding/i,
        words(state).slice(0, 120),
      );
    }
  });
});
