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

/* ──────────────────────────────────────────────────────────────── the record ───── */

export interface TradeReview extends ReviewDraft {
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
