/**
 * The trader's own account of how they traded.
 *
 * ─── Three records, deliberately separate ──────────────────────────────────────────
 *
 * The trade is what happened: fills, timing, money, all derived and none of it an
 * opinion. The playbook revision is what they meant to do, frozen as it stood. This is
 * the third and the only one they write in their own voice — how they believe they
 * executed it.
 *
 * Vertsai does not derive any of it. A losing trade can be cleanly executed and a
 * winning one badly, and the moment software starts inferring execution quality from
 * P&L it has stopped recording evidence and started agreeing with the outcome. Every
 * value here is chosen by the trader.
 *
 * ─── What the words are for ────────────────────────────────────────────────────────
 *
 * The factors are observations, not diagnoses. "Hesitation" means a trader noticed
 * themselves hesitating, not that Vertsai has decided anything about them. Stored as
 * stable ids rather than their labels, so the wording can be improved later without
 * rewriting anybody's history — and so counting them is counting one thing.
 */

import { isExactInstant } from "./executions.ts";
import { isSetupId, isSetupRevision } from "./playbook.ts";

/* ─────────────────────────────────────────────────────────────── adherence ───── */

export const ADHERENCE_VALUES = ["yes", "partly", "no"] as const;
export type Adherence = (typeof ADHERENCE_VALUES)[number];

export const ADHERENCE_LABELS: Record<Adherence, string> = {
  yes: "Yes",
  partly: "Partly",
  no: "No",
};

export function isAdherence(value: unknown): value is Adherence {
  return typeof value === "string" && (ADHERENCE_VALUES as readonly string[]).includes(value);
}

/**
 * Which question was asked.
 *
 * A trade filed under a playbook setup is measured against that setup; one that is not
 * is measured against whatever the trader had in mind. Asking "did you follow your
 * setup?" of a trade with no setup would be asking about something that does not exist,
 * and a trader has no honest answer to give.
 *
 * The wording follows the trade's own link, so archiving a setup changes nothing: the
 * trade is still filed under it, so the question is still about it.
 */
export function adherenceQuestion(hasSetup: boolean): string {
  return hasSetup ? "Did you follow your setup?" : "Did you follow your plan?";
}

export function adherenceSummaryLabel(hasSetup: boolean): string {
  return hasSetup ? "Setup followed" : "Plan followed";
}

/* ─────────────────────────────────────────────────────────────── execution ───── */

export const EXECUTION_VALUES = ["clean", "okay", "poor"] as const;
export type ExecutionQuality = (typeof EXECUTION_VALUES)[number];

export const EXECUTION_LABELS: Record<ExecutionQuality, string> = {
  clean: "Clean",
  okay: "Okay",
  poor: "Poor",
};

export function isExecutionQuality(value: unknown): value is ExecutionQuality {
  return typeof value === "string" && (EXECUTION_VALUES as readonly string[]).includes(value);
}

/* ───────────────────────────────────────────────────────────────── factors ───── */

/** The id is what is stored and counted; the label is only ever what is drawn. */
export const REVIEW_FACTORS = [
  { id: "hesitation", label: "Hesitation" },
  { id: "impatience", label: "Impatience" },
  { id: "fomo", label: "FOMO" },
  { id: "fear", label: "Fear" },
  { id: "overconfidence", label: "Overconfidence" },
  { id: "revenge", label: "Revenge" },
  { id: "distraction", label: "Distraction" },
  { id: "changed-plan", label: "Changed my plan" },
  { id: "poor-sizing", label: "Poor sizing" },
  { id: "early-entry", label: "Early entry" },
  { id: "late-entry", label: "Late entry" },
  { id: "early-exit", label: "Early exit" },
  { id: "late-exit", label: "Late exit" },
  { id: "none", label: "None" },
] as const;

export type ReviewFactor = (typeof REVIEW_FACTORS)[number]["id"];

/** The one factor that is a statement about all the others. */
export const NO_FACTORS: ReviewFactor = "none";

export const REVIEW_FACTOR_LABELS: Record<ReviewFactor, string> = Object.fromEntries(
  REVIEW_FACTORS.map((factor) => [factor.id, factor.label]),
) as Record<ReviewFactor, string>;

export function isReviewFactor(value: unknown): value is ReviewFactor {
  /*
   * `in` is deliberately not used here. REVIEW_FACTOR_LABELS is an ordinary object,
   * so inherited names such as `constructor` and `toString` are "in" it even though
   * Vertsai has never offered them. A direct Server Action request could otherwise get
   * one of those names through validation and have orderFactors silently drop it.
   */
  return typeof value === "string" && Object.hasOwn(REVIEW_FACTOR_LABELS, value);
}

/**
 * Toggling one factor, with "None" meaning what it says.
 *
 * "None" is not a fourteenth observation; it is the assertion that there were no others.
 * So it cannot sit beside them: choosing it clears the rest, and choosing anything else
 * clears it. Left to coexist, "None · Hesitation" would be a record that contradicts
 * itself, and every later count of either would be reading a contradiction.
 *
 * Pure, and shared by the chips and the server, so the browser cannot arrive at a
 * selection the server would then have to reject.
 */
export function toggleFactor(
  current: readonly ReviewFactor[],
  factor: ReviewFactor,
): ReviewFactor[] {
  if (current.includes(factor)) {
    return current.filter((value) => value !== factor);
  }
  if (factor === NO_FACTORS) return [NO_FACTORS];
  return orderFactors([...current.filter((value) => value !== NO_FACTORS), factor]);
}

/**
 * Stored in the order they are presented, deduplicated.
 *
 * A stable order rather than the order they were clicked in: two reviews that say the
 * same thing should be the same array, or every later comparison has to sort first.
 */
export function orderFactors(factors: readonly ReviewFactor[]): ReviewFactor[] {
  const chosen = new Set(factors);
  return REVIEW_FACTORS.filter((factor) => chosen.has(factor.id)).map((factor) => factor.id);
}

/* ──────────────────────────────────────────────────────────────────── text ───── */

/**
 * Long enough for a real answer, short enough that it stays one.
 *
 * A note is 5000 because a note is the whole story of a trade. These are three prompts
 * with a specific question each, and a limit that invites an essay gets one that nobody
 * reads back — least of all the trader, six months later, looking for a pattern.
 */
export const MAX_REVIEW_TEXT = 1000;

/* ────────────────────────────────────────────────────────────── validation ───── */

export interface ReviewInput {
  adherence: string;
  execution: string;
  factors: readonly string[];
  wentWell: string;
  differently: string;
  mindset: string;
}

export interface ReviewDraft {
  adherence: Adherence;
  execution: ExecutionQuality;
  factors: ReviewFactor[];
  wentWell: string | null;
  differently: string | null;
  mindset: string | null;
}

export type ReviewFieldErrors = Partial<
  Record<"adherence" | "execution" | "factors" | "wentWell" | "differently" | "mindset", string>
>;

export type ReviewValidation =
  | { ok: true; draft: ReviewDraft }
  | { ok: false; errors: ReviewFieldErrors; message: string };

const TEXT_FIELDS = [
  ["wentWell", "What went well"],
  ["differently", "What you would do differently"],
  ["mindset", "Mindset"],
] as const;

/**
 * What a submitted review becomes.
 *
 * The two choices are required — a review that says nothing about adherence or execution
 * is not a review — and the three prose fields are not. A trader who has said "Partly"
 * and "Poor" and chosen "Late entry" has already recorded something worth counting, and
 * demanding paragraphs before that can be saved is how a review layer stops being used.
 *
 * An unrecognised factor is refused rather than dropped. Silently discarding it would
 * mean the trader's record and their screen disagree about what they said.
 */
export function validateReviewInput(input: unknown): ReviewValidation {
  const errors: ReviewFieldErrors = {};
  const source =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};

  if (!isAdherence(source.adherence)) {
    errors.adherence = "Choose one.";
  }
  if (!isExecutionQuality(source.execution)) {
    errors.execution = "Choose one.";
  }

  if (!Array.isArray(source.factors)) {
    errors.factors = "Those factors could not be read.";
  } else {
    const unknown = source.factors.filter((factor) => !isReviewFactor(factor));
    if (unknown.length > 0) {
      errors.factors = "One of those factors is not one Vertsai offers.";
    } else if (
      source.factors.includes(NO_FACTORS) &&
      source.factors.some((factor) => factor !== NO_FACTORS)
    ) {
      errors.factors = "None means nothing else affected this trade; choose one or the other.";
    }
  }

  const text: Record<string, string | null> = {};
  for (const [field, label] of TEXT_FIELDS) {
    const value = source[field];
    if (typeof value !== "string") {
      errors[field] = `${label} could not be read.`;
      continue;
    }
    const trimmed = value.trim();
    if (trimmed.length > MAX_REVIEW_TEXT) {
      errors[field] = `${label} is ${trimmed.length} characters. The limit is ${MAX_REVIEW_TEXT}.`;
      continue;
    }
    text[field] = trimmed === "" ? null : trimmed;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors, message: "Check the highlighted answers." };
  }

  return {
    ok: true,
    draft: {
      adherence: source.adherence as Adherence,
      execution: source.execution as ExecutionQuality,
      factors: orderFactors(source.factors as ReviewFactor[]),
      wentWell: text.wentWell ?? null,
      differently: text.differently ?? null,
      mindset: text.mindset ?? null,
    },
  };
}

/* ───────────────────────────────────────────────────────── setup provenance ───── */

/**
 * The playbook context an adherence answer was actually about.
 *
 * ─── Why this is recorded and accountId is not ─────────────────────────────────────
 *
 * A review's account is a fact that lives on the trade, and copying it here would be a
 * mirror that goes stale the moment a trade is refiled. This is the opposite: what the
 * trader was answering about exists nowhere else. Once the trade is reassigned, the
 * question "which setup was that Yes about?" has no other source.
 *
 * Without it, a trade moved from Setup A to Setup B silently converts an answer about A
 * into evidence about B — and a trade that had no setup at all converts an answer about
 * the trader's own unwritten plan into evidence about whichever setup is attached later.
 * Neither is a claim the trader ever made.
 */
export interface ReviewedSetup {
  setupId: string;
  /** The setup revision in force on the trade when the review was written. */
  revision: number;
}

/**
 * How much is known about what an adherence answer referred to.
 *
 * Five states, and the distinction between the last two is the whole point: an answer
 * whose context can be established is evidence about a setup, and one whose context
 * cannot is evidence only about the trader.
 */
export type SetupProvenance =
  /** Recorded, and the trade still names that setup. */
  | { kind: "confirmed"; setup: ReviewedSetup }
  /** Recorded, but the trade has since been reassigned. Evidence about the OLD setup. */
  | { kind: "superseded"; setup: ReviewedSetup }
  /** Recorded as having no setup: the trader was asked about their plan. */
  | { kind: "planned" }
  /** Not recorded, but the review was written after the current link was made. */
  | { kind: "inferred"; setup: ReviewedSetup }
  /** Not recorded and not safely knowable. Never attributed to any setup. */
  | { kind: "unknown" };

/** The setup an answer is evidence about, or null when nothing may be attributed. */
export function attributableSetup(provenance: SetupProvenance): ReviewedSetup | null {
  switch (provenance.kind) {
    case "confirmed":
    case "superseded":
    case "inferred":
      return provenance.setup;
    case "planned":
    case "unknown":
      return null;
  }
}

/**
 * What a stored `reviewedSetup` field actually says, including that it says nothing.
 *
 * Four states, and the fourth is the one that matters. A field that is present but
 * unreadable is not the same fact as a field that records having had no setup, and
 * normalising one into the other would turn corruption into a confident historical
 * claim — Vertsai asserting the trader answered about no setup when what it really has
 * is a value it cannot parse.
 */
export type StoredSetupContext =
  /**
   * No such field: a review written before provenance was captured at all.
   *
   * The only state the constrained legacy inference below may act on, because it is the
   * only one where Vertsai never looked. Nothing written since records this.
   */
  | { state: "absent" }
  /** Explicitly null: a recorded answer about having had no setup. */
  | { state: "none" }
  /** A readable setup and revision. */
  | { state: "setup"; setup: ReviewedSetup }
  /**
   * Recorded, at review time, as not knowable.
   *
   * Vertsai inspected the trade when the review was written and could not trust what it
   * found. That is a durable finding about this review, not a gap waiting to be filled:
   * repairing the trade afterwards proves what the setup is *now* and says nothing about
   * what the trader was looking at when they answered. Permanently unattributable.
   */
  | { state: "unknown" }
  /** Present and unparseable. Never a fact, and never attributed to anything. */
  | { state: "unreadable" };

/**
 * How "we looked, and could not tell" is written down.
 *
 * A scalar beside a field that otherwise holds an object or a null, which is what makes
 * it unmistakable: no setup link can be a bare string, so this can never be confused for
 * one, and a reader that does not know the sentinel falls through to `unreadable` — which
 * is unattributable too. The unsafe direction is closed even for a reader that has not
 * been taught about it.
 */
export const UNKNOWN_SETUP = "unknown";

/**
 * Whether a value is a setup context that may be treated as historical evidence.
 *
 * Validated against the playbook's own rules rather than a looser pair of checks that
 * happens to live here. A setup id that could never have addressed a document, or a
 * revision that could never have existed, does not describe a weaker piece of evidence
 * about which rules a trader was following — it describes none, and admitting it would
 * put an unresolvable reference at the centre of an attributed statistic.
 */
export function isReviewedSetup(value: unknown): value is ReviewedSetup {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as { setupId?: unknown; revision?: unknown };
  return isSetupId(candidate.setupId) && isSetupRevision(candidate.revision);
}

/**
 * Reads the field once, for every boundary that needs it.
 *
 * Kept here rather than in each repository so the three-plus-one states are decided in
 * one place. What a boundary then does with `unreadable` is its own decision: the review
 * repository refuses the document, and the Insights reader keeps the trader's answers
 * while attributing them to no setup. Both are honest; neither invents a null.
 */
export function storedSetupContext(data: {
  readonly [key: string]: unknown;
}): StoredSetupContext {
  if (!("reviewedSetup" in data)) return { state: "absent" };

  const stored = data.reviewedSetup;
  if (stored === null) return { state: "none" };
  if (stored === UNKNOWN_SETUP) return { state: "unknown" };
  if (isReviewedSetup(stored)) {
    return { state: "setup", setup: { setupId: stored.setupId, revision: stored.revision } };
  }
  return { state: "unreadable" };
}

/** An exact instant as epoch milliseconds, or null where there is no instant to compare. */
function instantMs(value: string | null): number | null {
  if (!isExactInstant(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * What an adherence answer was about, from the review and the trade as they stand.
 *
 * An absent context means the review predates the field. Only one fallback is used, and
 * only because it is sound: the review form renders its question from the trade's setup
 * at the time it is drawn, so a review saved at or after the current association was
 * necessarily answered about that setup. That inference needs two exact instants to
 * compare; where either is missing or unparseable the comparison is meaningless, and an
 * answer that cannot be placed must not be placed anyway.
 *
 * `none` and `absent` are different facts and are never collapsed: the first is a
 * recorded answer about having no setup, the second is missing history. `unreadable` is
 * a third thing again — a value that exists and cannot be trusted — and it is attributed
 * to nothing rather than being read as either.
 *
 * Confirmation requires the revision to match as well as the id. A rule edited after the
 * fact makes today's setup a different thing from the one the trader answered about, so
 * the answer stays evidence about the revision it was given against and the trade is
 * reported as having moved on.
 */
export function setupProvenance(
  review: { context: StoredSetupContext; updatedAt: string | null },
  trade: { setup: { setupId: string; revision: number; associatedAt: string | null } | null },
): SetupProvenance {
  switch (review.context.state) {
    case "none":
      return { kind: "planned" };

    /*
     * Both refuse inference, and the difference between them is where they are refused
     * rather than whether. `unknown` is a recorded finding this boundary honours; an
     * `unreadable` value is corruption the review repository rejects outright and this
     * one merely declines to interpret.
     */
    case "unknown":
    case "unreadable":
      return { kind: "unknown" };

    case "setup": {
      const reviewed = review.context.setup;
      const unchanged =
        trade.setup !== null &&
        trade.setup.setupId === reviewed.setupId &&
        trade.setup.revision === reviewed.revision;
      return unchanged
        ? { kind: "confirmed", setup: reviewed }
        : { kind: "superseded", setup: reviewed };
    }

    /*
     * The one fallback, and it is available only here. A review written since provenance
     * was captured records what was found — including that nothing could be — so absence
     * now means exactly one thing: nobody ever looked, because the field did not exist.
     * Inferring for those is sound; inferring for a review that looked and came back
     * empty would let a later repair of the trade manufacture a history.
     */
    case "absent": {
      const { setup } = trade;
      if (setup === null) return { kind: "unknown" };

      /*
       * Compared as instants rather than as text. Both are written with a Z, but an exact
       * instant may carry an explicit offset, and +05:00 sorts after Z while happening
       * before it — a string comparison would silently invert the one ordering this
       * inference rests on.
       */
      const associated = instantMs(setup.associatedAt);
      const reviewed = instantMs(review.updatedAt);
      if (associated === null || reviewed === null || associated > reviewed) {
        return { kind: "unknown" };
      }

      return { kind: "inferred", setup: { setupId: setup.setupId, revision: setup.revision } };
    }
  }
}

/* ──────────────────────────────────────────────────────────────── the record ───── */

export interface TradeReview extends ReviewDraft {
  /**
   * What the adherence answer was about, as it stood when the review was written.
   *
   * Given parsed rather than as the stored encoding, so a caller reads a state it must
   * handle exhaustively instead of a value it has to know the conventions for. Never
   * `unreadable` — the repository refuses such a document rather than returning one.
   */
  setupContext: StoredSetupContext;
  /** The trade this is about. Also the document's id, so there is only ever one. */
  tradeId: string;
  /** Optimistic concurrency token; incremented by each repository update. */
  revision: number;
  createdAt: string;
  updatedAt: string;
}

/** A blank review, for a trade nobody has reviewed yet. */
export function emptyReviewInput(): ReviewInput {
  return { adherence: "", execution: "", factors: [], wentWell: "", differently: "", mindset: "" };
}

/** An existing review, back in the shape the form edits. */
export function reviewToInput(review: TradeReview): ReviewInput {
  return {
    adherence: review.adherence,
    execution: review.execution,
    factors: [...review.factors],
    wentWell: review.wentWell ?? "",
    differently: review.differently ?? "",
    mindset: review.mindset ?? "",
  };
}
