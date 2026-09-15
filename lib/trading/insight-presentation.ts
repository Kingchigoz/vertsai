import {
  EVIDENCE,
  concentrationOf,
  namedFactors,
  rate,
  type AssessedComparison,
  type EvidenceTier,
  type EvidenceWindow,
  type InsightFacts,
  type MoneyComparison,
  type MoneyGroup,
  type MoneyUnavailable,
  type QualityFacts,
  type Rate,
  type SetupFacts,
  type VetoReason,
} from "./insights.ts";
import {
  ADHERENCE_LABELS,
  EXECUTION_LABELS,
  REVIEW_FACTOR_LABELS,
} from "./review.ts";
import { formatPnl, money } from "./money.ts";

/**
 * The trader a record describes.
 *
 * ─── What this layer is for ────────────────────────────────────────────────────────
 *
 * Phase 4A answers "what is true". This answers "what is there to look at, and what may be
 * said about it". It reads the tier and the vetoes the engine already decided and renders
 * them; it never decides them, never recomputes a rate and never reaches a conclusion the
 * engine did not reach. Every share it hands to a component came from the engine's own
 * rate(), so no component divides anything and no figure on screen has a second origin.
 *
 * ─── Chapters, because a profile has parts ─────────────────────────────────────────
 *
 * A trader does not come here with one question. Sometimes it is "has anything changed",
 * sometimes "how am I actually trading", sometimes "which of my setups do I really run".
 * Those are different rooms, and a page that answers all of them at once answers none of
 * them well. So the evidence is organised into chapters, each with its own summary figure,
 * and the summary figures together are the navigation — one glance says how much of the
 * profile the record can fill in and where the depth is.
 *
 * ─── The line every chapter holds ──────────────────────────────────────────────────
 *
 * Findings are claims and carry the engine's guardrails. Everything else here is a census —
 * counts of answers a trader gave — and makes no claim that would need a tier behind it.
 * The two are never dressed alike, and a census is never narrated into a trend: drawing
 * twelve months of activity is a fact about the record, and saying "your reviewing has
 * slipped" is a claim about the person that Phase 4A has no eligibility rules for.
 *
 * ─── What it must never say ────────────────────────────────────────────────────────
 *
 * Nothing causal. The engine measures association across a bounded window of a trader's own
 * history; it has no controls, no counterfactual and no mechanism.
 */

/* ────────────────────────────────────────────────────────────────── grammar ───── */

/** Singular or plural, so no sentence ever reads "1 trades". */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/**
 * A rate as a percentage, or nothing at all.
 *
 * Null where the denominator was zero — Phase 4A models that explicitly, and rendering it as
 * "0%" would turn "nothing was counted" into "none of them", which is a different and much
 * stronger claim. Used only where the counts it came from are written beside it.
 */
export function percent(value: Rate): string | null {
  return value.value === null ? null : `${Math.round(value.value * 100)}%`;
}

/** A share as whole percentage points, for a gap rather than a proportion. */
function points(share: number): number {
  return Math.round(Math.abs(share) * 100);
}

/* ────────────────────────────────────────────────────────── the shared parts ───── */

/**
 * One slice of a tally, carrying the engine's own share so nothing downstream divides.
 *
 * The share is written out here as well as kept as a rate, because at a mature sample a
 * reader wants the figure and at a thin one they must not have it. Which of those applies is
 * the drawing floor's decision, made once by the view that owns the tally — a component only
 * chooses whether to print what it was handed.
 */
export interface Segment {
  key: string;
  label: string;
  n: number;
  share: Rate;
  /** The same share as a percentage, or null where nothing was counted. */
  percent: string | null;
}

function segmentsOf(
  entries: readonly { key: string; label: string; n: number }[],
  of: number,
): Segment[] {
  return entries.map((entry) => {
    const share = rate(entry.n, of);
    return { ...entry, share, percent: percent(share) };
  });
}

/**
 * Whether a share may be drawn from this many answers.
 *
 * ─── Why a floor at all ────────────────────────────────────────────────────────────
 *
 * A band two thirds filled off three answers reads as a law. The counts beside it say "2 and
 * 1" and the picture says "usually", and the picture is what a trader remembers. Below this
 * the counts carry the whole reading and only the drawing waits.
 *
 * ─── Why this floor and not a new one ──────────────────────────────────────────────
 *
 * It is the engine's own smallest group. Below EVIDENCE.minGroup.early Phase 4A will not
 * look at a side of a comparison at all, and inventing a second number here would mean two
 * ideas of "too small" drifting apart — with the one that governs a picture being the one
 * nobody could find.
 */
export function drawableFrom(of: number): boolean {
  return of >= EVIDENCE.minGroup.early;
}

/** Trades that finished either way. A trade that finished level decided nothing. */
function decided(side: MoneyGroup): number {
  return side.wins + side.losses;
}

/* ──────────────────────────────────────────────────────────── evidence tier ───── */

/**
 * How much a finding may be leaned on, in words.
 *
 * The engine's top tier is called `strong` and describes how much evidence there is rather
 * than how large the effect is. "Strong" on the page would be read as the second thing, so
 * the labels talk about the pattern rather than grading it.
 *
 * `insufficient` has no label because it has no presentation. A refused comparison is not
 * shown quietly — its findings are not shown.
 */
export function tierLabel(tier: EvidenceTier): string | null {
  switch (tier) {
    case "strong":
      return "Meaningful pattern";
    case "meaningful":
      return "Worth watching";
    case "early":
      return "Early signal";
    case "insufficient":
      return null;
  }
}

/* ──────────────────────────────────────────────────────────────── chapters ───── */

export const CHAPTER_IDS = ["worth", "trading", "setups", "noticed", "record"] as const;
export type ChapterId = (typeof CHAPTER_IDS)[number];

/**
 * How much of a dimension the record can fill in.
 *
 * Three states and no adjective: the mark says how full, and the figure beside it says what
 * is actually in there. A word like "strong" or "good" in this position would be a grade on
 * the trader, which is a thing nothing on this screen is allowed to hand out.
 */
export type Fullness = "full" | "part" | "none";

export interface Chapter {
  id: ChapterId;
  name: string;
  /** What this chapter is about, in one line. */
  about: string;
  /** Its own live summary. A count, never an adjective. */
  figure: string;
  fullness: Fullness;
}

/** Reviews Phase 4A could attribute to a setup, which is never all of them. */
function attributedReviews(setups: readonly SetupFacts[]): number {
  return setups.reduce((sum, setup) => sum + setup.reviewed, 0);
}

export function chapters(facts: InsightFacts): Chapter[] {
  const { quality, window } = facts;
  const found = findings(facts).filter((item) => item.state === "found").length;
  const asked = facts.money.state === "available" ? facts.money.comparisons.length : 2;
  const named = namedFactors(quality).length;
  const drawableSetups = facts.setups.filter((setup) => drawableFrom(setup.reviewed)).length;

  return [
    {
      id: "worth",
      name: "What it's worth",
      about:
        "Whether how you trade shows up in what you made. The only place Vertsai makes a " +
        "claim, and the only place it applies its guardrails.",
      figure:
        quality.reviewed === 0
          ? "Nothing reviewed"
          : `${found} of ${asked} answered`,
      fullness: quality.reviewed === 0 ? "none" : found > 0 ? "full" : "part",
    },
    {
      id: "trading",
      name: "How you trade",
      about:
        "The two questions every review asks: whether you followed your setup, and how " +
        "cleanly you executed. Counts of your own answers, and nothing more.",
      figure:
        quality.reviewed === 0
          ? "Nothing reviewed"
          : `${quality.adherence.yes} / ${quality.reviewed} followed`,
      fullness:
        quality.reviewed === 0 ? "none" : drawableFrom(quality.reviewed) ? "full" : "part",
    },
    {
      id: "setups",
      name: "Your setups",
      about:
        "How faithfully you have run each setup you trade. Vertsai attributes discipline to " +
        "a setup and stops there — never money, never a win rate, never a ranking.",
      figure:
        facts.setups.length === 0
          ? "None attributed"
          : `${facts.setups.length} ${plural(facts.setups.length, "setup", "setups")}`,
      fullness:
        facts.setups.length === 0 ? "none" : drawableSetups > 0 ? "full" : "part",
    },
    {
      id: "noticed",
      name: "What you notice",
      about:
        "What you said was going on at the time. The one thing here Vertsai could never " +
        "work out for itself.",
      figure:
        quality.factorsRead === 0
          ? "Nothing answered"
          : named === 0
            ? "Nothing named"
            : `${named} ${plural(named, "answer", "answers")} named`,
      fullness: quality.factorsRead === 0 ? "none" : named === 0 ? "part" : "full",
    },
    {
      id: "record",
      name: "The record",
      about:
        "What Vertsai actually read, when you were trading, and how much of it you have " +
        "told it about.",
      figure:
        window.tradesTotal === 0
          ? "Nothing recorded"
          : `${quality.reviewed} / ${quality.trades} reviewed`,
      fullness:
        window.tradesTotal === 0
          ? "none"
          : facts.activity.length >= ACTIVITY_MIN_MONTHS
            ? "full"
            : "part",
    },
  ];
}

/**
 * Which chapter is open.
 *
 * ─── Resolution, never a lookup ────────────────────────────────────────────────────
 *
 * The requested id comes from the URL, so it is matched against the chapters this account
 * actually has rather than trusted. Anything unrecognised falls through to the default
 * silently: a query parameter is a request, not a grant, and there is nothing here that a
 * guessed value could reach.
 *
 * ─── Why the default is the fullest ────────────────────────────────────────────────
 *
 * A trader arriving with no opinion should land on the chapter with the most in it, which on
 * a mature account is whatever Vertsai has actually found and on a new one is the record
 * itself. Landing on a permanently empty room would teach a returning trader that this page
 * has nothing for them.
 */
export function resolveChapter(requested: unknown, all: readonly Chapter[]): Chapter {
  if (typeof requested === "string") {
    const asked = all.find((chapter) => chapter.id === requested);
    if (asked) return asked;
  }

  return (
    all.find((chapter) => chapter.fullness === "full") ??
    all.find((chapter) => chapter.fullness === "part") ??
    all[all.length - 1]!
  );
}

/* ──────────────────────────────────────────────────────────────── findings ───── */

/** What Vertsai puts to a record. Keyed by the engine's own comparison ids. */
const QUESTIONS: Record<string, { question: string; about: string }> = {
  "adherence-money": {
    question: "Does following your plan show up in what you made?",
    about: "Trades you said you followed your plan on, against trades you said you did not.",
  },
  "execution-money": {
    question: "Does executing cleanly show up in what you made?",
    about: "Trades you executed cleanly, against everything else.",
  },
};

export const QUESTIONS_ASKED: readonly string[] = Object.keys(QUESTIONS);

/** One trade, one mark: the sample is the picture, so it can never be exaggerated. */
export type DotTone = "won" | "lost" | "level" | "held" | "wanting";

export interface DotGroup {
  key: string;
  n: number;
  tone: DotTone;
}

/**
 * How wide a field of marks is set.
 *
 * Roughly square, so a sample reads as an area rather than a line, and shared across both
 * sides of a comparison so the two blocks are directly comparable. Bounded at both ends:
 * under six columns a small side becomes a stripe, over sixteen a large one becomes a band
 * too wide to take in at once.
 */
export function columnsFor(largest: number): number {
  return Math.min(16, Math.max(6, Math.ceil(Math.sqrt(Math.max(largest, 1)))));
}

export interface Population {
  label: string;
  n: number;
  won: number;
  lost: number;
  level: number;
  decided: number;
  dots: DotGroup[];
  /** What the field says, in words. */
  reading: string;
  /** Won over decided. The engine's own arithmetic. */
  winRate: Rate;
  money: string;
  gained: boolean;
}

/* ──────────────────────────────────────────────────── the guardrails, compact ───── */

export type GateId = "reviewed" | "group" | "balance" | "effect" | "concentration";
export type GateState = "met" | "unmet" | "blocking" | "withheld";

export interface Gate {
  id: GateId;
  label: string;
  /** The line, in words. */
  threshold: string;
  /** Where this comparison stands, or null where the reading is withheld. */
  reads: string | null;
  state: GateState;
}

const VETO_PRIORITY: readonly VetoReason[] = [
  "too-few-reviewed",
  "group-too-small",
  "groups-imbalanced",
  "outlier-dominates",
  "effect-too-small",
];

const GATE_OF: Record<VetoReason, GateId> = {
  "too-few-reviewed": "reviewed",
  "group-too-small": "group",
  "groups-imbalanced": "balance",
  "effect-too-small": "effect",
  "outlier-dominates": "concentration",
};

/** The guardrail the page names, when more than one fired. */
export function blockingGate(vetoes: readonly VetoReason[]): GateId | null {
  const fired = new Set(vetoes);
  const reason = VETO_PRIORITY.find((candidate) => fired.has(candidate));
  return reason === undefined ? null : GATE_OF[reason];
}

/**
 * The tests a claim had to pass, or the ones it did not.
 *
 * ─── Why a trader is shown these at all ────────────────────────────────────────────
 *
 * Every trading journal shows a statistic. The thing that makes this one worth trusting is
 * that it publishes the tests a statistic has to pass and declines, with its working, when
 * one fails. That belongs in the product — but behind a disclosure rather than in front of
 * the finding, because the answer is what a trader came for and the working is what they
 * check when they doubt it.
 *
 * ─── The withholding rule ──────────────────────────────────────────────────────────
 *
 * The last two guardrails measure an outcome. On a comparison the engine threw out they
 * report nothing at all: saying "the gap cleared the noise floor" about a refused comparison
 * is a partial finding in a diagnostic's clothing. What a refused comparison may still show
 * is how much evidence it has, because that is a fact about the record rather than about the
 * result, and it is the only part a trader can act on.
 */
export function guardrails(
  assessed: AssessedComparison,
  quality: QualityFacts,
  answered: boolean,
): Gate[] {
  const { left, right } = assessed.comparison;
  const fired = new Set(assessed.evidence.vetoes);
  const blocker = blockingGate(assessed.evidence.vetoes);

  const smaller = Math.min(left.n, right.n);
  const larger = Math.max(left.n, right.n);
  const balance = rate(smaller, larger);
  const effect = assessed.evidence.effect;
  const concentration = Math.max(concentrationOf(left) ?? 0, concentrationOf(right) ?? 0);

  const volume = (id: GateId, veto: VetoReason): GateState =>
    blocker === id ? "blocking" : fired.has(veto) ? "unmet" : "met";

  /* A guardrail that measures the outcome says nothing about a refused comparison. */
  const outcome = (id: GateId): GateState =>
    answered ? "met" : blocker === id ? "blocking" : "withheld";

  return [
    {
      id: "reviewed",
      label: "Enough of a record",
      threshold: `${EVIDENCE.minReviewed.early} reviewed trades before anything is weighed`,
      reads: `${quality.reviewed} reviewed`,
      state: volume("reviewed", "too-few-reviewed"),
    },
    {
      id: "group",
      label: "Enough on each side",
      threshold: `${EVIDENCE.minGroup.early} trades on the thinner side`,
      reads: `${smaller} ${plural(smaller, "trade", "trades")}`,
      state: volume("group", "group-too-small"),
    },
    {
      id: "balance",
      label: "Sides worth comparing",
      threshold: `the smaller side at least ${points(EVIDENCE.minBalance)}% of the larger`,
      reads: balance.value === null ? null : `${smaller} against ${larger}`,
      state: volume("balance", "groups-imbalanced"),
    },
    {
      id: "effect",
      label: "Far enough apart",
      threshold: `${points(EVIDENCE.minWinRateGap)} points between the two win rates`,
      reads: answered && effect !== null ? `${points(effect)} points apart` : null,
      state: outcome("effect"),
    },
    {
      id: "concentration",
      label: "Not one outsized trade",
      threshold: `no single trade past ${points(EVIDENCE.maxConcentration)}% of a side's movement`,
      reads: answered ? `largest is ${points(concentration)}%` : null,
      state: outcome("concentration"),
    },
  ];
}

/* ───────────────────────────────────────────────────────── found, or not yet ───── */

export interface Found {
  state: "found";
  id: string;
  question: string;
  about: string;
  tier: Exclude<EvidenceTier, "insufficient">;
  tierLabel: string;
  /**
   * The counts themselves, not a phrase summarising them. A sentence built from a trader's
   * own numbers cannot drift from the evidence and cannot point the wrong way when an effect
   * reverses; a summary of it could do both.
   */
  statement: string;
  /** How far apart the two sides came out, which an answered comparison has earned. */
  separation: string;
  populations: Population[];
  columns: number;
  gates: Gate[];
  basis: string;
}

export interface NotYet {
  state: "not-yet";
  id: string;
  question: string;
  about: string;
  /** `fault` is something somebody should look at; `gate` is the engine being careful. */
  tone: "gate" | "fault";
  reason: string;
  /** Reviews taken against reviews wanted, where the floor is what stands in the way. */
  progress: { have: number; needs: number; dots: DotGroup[]; columns: number } | null;
  gates: Gate[];
}

export type Question = Found | NotYet;

function statementOf(comparison: MoneyComparison): string | null {
  const { left, right } = comparison;
  if (decided(left) === 0 || decided(right) === 0) return null;

  const lead = `You won ${left.wins} of ${decided(left)} decided trades`;
  const tail = `and ${right.wins} of ${decided(right)}`;

  switch (comparison.id) {
    case "adherence-money":
      return `${lead} where you followed your plan, ${tail} where you did not.`;
    case "execution-money":
      return `${lead} where your execution was clean, ${tail} where it was not.`;
    default:
      return null;
  }
}

function populationOf(side: MoneyGroup, currency: string): Population {
  const level = side.n - decided(side);

  return {
    label: side.label,
    n: side.n,
    won: side.wins,
    lost: side.losses,
    level,
    decided: decided(side),
    dots: ([
      { key: "won", n: side.wins, tone: "won" },
      { key: "lost", n: side.losses, tone: "lost" },
      { key: "level", n: level, tone: "level" },
    ] satisfies DotGroup[]).filter((group) => group.n > 0),
    reading: `${side.wins} of ${decided(side)} won` + (level > 0 ? `, ${level} level` : ""),
    winRate: rate(side.wins, decided(side)),
    /*
     * Safe by construction: every one of these totals was accumulated through addMoney(),
     * which refuses a sum that leaves the exact integer range. A group that could not be
     * summed took its whole comparison with it before this was ever reached.
     */
    money: formatPnl(money(side.netPnlMinor, currency)),
    gained: side.netPnlMinor > 0,
  };
}

/**
 * What every finding is footed with.
 *
 * Three short statements, always all three: how much evidence it rests on, what "decided"
 * excludes, and that none of it is a cause. The last is unconditional on purpose — a
 * disclaimer that appears only sometimes teaches a trader that its absence means something.
 */
function basisOf(quality: QualityFacts): string {
  return (
    `Based on ${quality.reviewed} reviewed ` +
    `${plural(quality.reviewed, "trade", "trades")}. ` +
    "Trades that finished level are left out of the win/loss comparison. " +
    "This is an association, not a cause."
  );
}

function reasonFor(vetoes: readonly VetoReason[], quality: QualityFacts): string {
  switch (blockingGate(vetoes)) {
    case "reviewed":
      return (
        `Vertsai weighs nothing until ${EVIDENCE.minReviewed.early} trades on this account ` +
        `have been reviewed. You have ${quality.reviewed}.`
      );
    case "group":
      return (
        `Each side of this comparison needs at least ${EVIDENCE.minGroup.early} trades ` +
        "before Vertsai will weigh it."
      );
    case "balance":
      return "One side of this comparison is still too small to weigh against the other.";
    case "concentration":
      return (
        "One trade accounts for most of the money that moved on one side, so what this " +
        "comparison appears to show is that trade rather than how you trade."
      );
    case "effect":
      return (
        "The two sides have been performing too similarly for Vertsai to remark on the " +
        "difference."
      );
    default:
      return "Vertsai cannot weigh this comparison from the evidence on this account.";
  }
}

export interface MoneyRefusal {
  tone: "quiet" | "fault";
  text: string;
}

/**
 * Why no money is shown, in the trader's own terms.
 *
 * Four separate answers because they are four separate situations, and a page that gave one
 * answer to all of them would tell a trader with two currencies the same thing it tells a
 * trader whose data is corrupt.
 */
export function moneyRefusal(reason: MoneyUnavailable): MoneyRefusal {
  switch (reason) {
    case "no-reviews":
      return { tone: "quiet", text: "No reviewed trades on this account yet." };
    case "mixed-currency":
      return {
        tone: "quiet",
        text:
          "Trades on this account are recorded in more than one currency, " +
          "which Vertsai will not add together.",
      };
    case "out-of-safe-range":
      return {
        tone: "fault",
        text:
          "A stored figure on this account is outside the range Vertsai can total exactly, " +
          "so nothing is compared here.",
      };
    case "unreadable-evidence":
      return {
        tone: "fault",
        text: "A stored figure on this account could not be read, so nothing is compared here.",
      };
  }
}

function progressTo(have: number, needs: number): NotYet["progress"] {
  const held = Math.min(have, needs);
  return {
    have,
    needs,
    columns: columnsFor(needs),
    dots: ([
      { key: "held", n: held, tone: "held" },
      { key: "wanting", n: Math.max(0, needs - held), tone: "wanting" },
    ] satisfies DotGroup[]).filter((group) => group.n > 0),
  };
}

/**
 * Every question, answered whole or refused whole.
 *
 * One gate, and it is the engine's own verdict: a tier with no label is a comparison Phase 4A
 * refused. There is deliberately no second check here that could drift from the first, and no
 * path that makes a finding out of a veto — so no outcome figure from a refused comparison
 * reaches the page in any form.
 */
export function findings(facts: InsightFacts): Question[] {
  const { money: assessed, quality } = facts;

  if (assessed.state !== "available") {
    const refusal = moneyRefusal(assessed.reason);
    return QUESTIONS_ASKED.map((id) => ({
      state: "not-yet",
      id,
      ...QUESTIONS[id]!,
      tone: refusal.tone === "fault" ? "fault" : "gate",
      reason: refusal.text,
      progress:
        assessed.reason === "no-reviews" ? progressTo(0, EVIDENCE.minReviewed.early) : null,
      gates: [],
    }));
  }

  const asked: Question[] = [];

  for (const comparison of assessed.comparisons) {
    const known = QUESTIONS[comparison.comparison.id];
    /* A comparison this file cannot phrase is not described by a guess. */
    if (known === undefined) continue;

    const label = tierLabel(comparison.evidence.tier);
    const statement = label === null ? null : statementOf(comparison.comparison);

    if (label === null || statement === null) {
      const blocking = blockingGate(comparison.evidence.vetoes);
      asked.push({
        state: "not-yet",
        id: comparison.comparison.id,
        ...known,
        tone: "gate",
        reason: reasonFor(comparison.evidence.vetoes, quality),
        progress:
          blocking === "reviewed"
            ? progressTo(quality.reviewed, EVIDENCE.minReviewed.early)
            : null,
        gates: guardrails(comparison, quality, false),
      });
      continue;
    }

    const { left, right, currency } = comparison.comparison;

    asked.push({
      state: "found",
      id: comparison.comparison.id,
      ...known,
      tier: comparison.evidence.tier as Exclude<EvidenceTier, "insufficient">,
      tierLabel: label,
      statement,
      separation:
        comparison.evidence.effect === null
          ? "Far enough apart to be worth remarking on."
          : `${points(comparison.evidence.effect)} points apart in win rate, against a floor ` +
            `of ${points(EVIDENCE.minWinRateGap)}.`,
      populations: [populationOf(left, currency), populationOf(right, currency)],
      columns: columnsFor(Math.max(left.n, right.n)),
      gates: guardrails(comparison, quality, true),
      basis: basisOf(quality),
    });
  }

  return asked;
}

/* ─────────────────────────────────────────────────────────────── how you trade ───── */

/**
 * One of the two questions every review asks, counted.
 *
 * ─── Why the middle answer gets a note of its own ──────────────────────────────────
 *
 * "Partly" is the most interesting bucket on this screen and the easiest to misread. Phase
 * 4A keeps it out of the direct Yes-against-No money comparison while preserving it as its
 * own count here. A trader who does not know which of those is happening cannot read their
 * own figure, so the chapter says it outright rather than leaving it to be discovered.
 */
export interface Tally {
  id: "adherence" | "execution";
  label: string;
  question: string;
  /** The plain statement, which is what a screen reader is given in place of the drawing. */
  sentence: string;
  of: number;
  segments: Segment[];
  drawable: boolean;
  /** How the engine treats the middle answer, said plainly. */
  note: string;
}

export function tallies(quality: QualityFacts): Tally[] {
  if (quality.reviewed === 0) return [];

  const of = quality.reviewed;
  const drawable = drawableFrom(of);
  const said = `${of} reviewed ${plural(of, "trade", "trades")}`;

  return [
    {
      id: "adherence",
      label: "Plan followed",
      question: "Did you follow your plan?",
      sentence: `You followed your plan on ${quality.adherence.yes} of ${said}.`,
      of,
      drawable,
      segments: segmentsOf(
        [
          { key: "yes", label: ADHERENCE_LABELS.yes, n: quality.adherence.yes },
          { key: "partly", label: ADHERENCE_LABELS.partly, n: quality.adherence.partly },
          { key: "no", label: ADHERENCE_LABELS.no, n: quality.adherence.no },
        ],
        of,
      ),
      note:
        `Partly is kept as its own answer here and left out of Vertsai's direct followed ` +
        `against not-followed comparison. You answered it on ${quality.adherence.partly} of ${said}.`,
    },
    {
      id: "execution",
      label: "Executed cleanly",
      question: "How cleanly did you execute?",
      sentence: `You executed cleanly on ${quality.execution.clean} of ${said}.`,
      of,
      drawable,
      segments: segmentsOf(
        [
          { key: "clean", label: EXECUTION_LABELS.clean, n: quality.execution.clean },
          { key: "okay", label: EXECUTION_LABELS.okay, n: quality.execution.okay },
          { key: "poor", label: EXECUTION_LABELS.poor, n: quality.execution.poor },
        ],
        of,
      ),
      note:
        `Okay is kept as its own answer here and counted as not clean wherever Vertsai ` +
        `compares. You answered it on ${quality.execution.okay} of ${said}.`,
    },
  ];
}

/* ──────────────────────────────────────────────────────────────── your setups ───── */

export interface SetupRow {
  setupId: string;
  name: string;
  /** Whether the setup still has a destination in the trader's current Playbook. */
  inPlaybook: boolean;
  reviewed: number;
  followed: number;
  rate: Rate;
  percent: string | null;
  sentence: string;
  /** The same fact where the setup's name is already beside it. */
  compact: string;
  segments: Segment[];
  drawable: boolean;
  /** This setup's reviewed trades against the most-reviewed one, so length is the sample. */
  extent: Rate;
}

/** A setup whose definition is no longer in the playbook. Its history still counted. */
export const REMOVED_SETUP = "No longer in your playbook";

/**
 * How many setups are listed before the rest are stated as a count.
 *
 * A playbook is usually a handful and every one fits. A trader who has been building one for
 * three years can have thirty, and thirty rows is a wall — so the ones carrying the most
 * reviewed trades are listed and the rest are reported as what they are.
 */
export const LEDGER_ROWS = 10;

export interface SetupView {
  rows: SetupRow[];
  /** What was left out, in one sentence, or null when nothing was. */
  remainder: string | null;
  /** The row a trader has opened, or null. */
  selected: SetupRow | null;
  /**
   * How much of the record is filed under a setup at all.
   *
   * Phase 4A attributes a review to a setup only where the provenance can be established, so
   * this is always a share of the reviews rather than all of them — and a trader looking at
   * a setup table deserves to know how much of their trading is not in it.
   */
  attributed: { n: number; of: number; sentence: string };
}

/**
 * How each setup was run, and only that.
 *
 * ─── What is deliberately absent ───────────────────────────────────────────────────
 *
 * No money, no win rate, no ranking. A trade is reviewed against the setup revision in force
 * when the trader answered, so what the engine can defend is the link between a setup and how
 * faithfully it was run — never between a setup and what it earned. A trader reading "best
 * setup" here would be reading a claim that was never made.
 *
 * ─── The order, and why it is not adherence ────────────────────────────────────────
 *
 * Phase 4A returns these by reviewed count and that order is kept. Sorting by adherence would
 * turn the chapter into a league table of the trader's own playbook, where the bottom row
 * reads as the bad setup — a judgement neither this page nor the engine ever makes. The
 * figures are all there; the eye can do the comparing.
 */
export function setupView(
  setups: readonly SetupFacts[],
  names: ReadonlyMap<string, string>,
  quality: QualityFacts,
  selectedId: unknown,
): SetupView {
  const rows = setupRows(setups.slice(0, LEDGER_ROWS), names);
  const rest = setups.slice(LEDGER_ROWS);
  const attributed = attributedReviews(setups);

  const selected =
    typeof selectedId === "string"
      ? (rows.find((row) => row.setupId === selectedId) ?? null)
      : null;

  return {
    rows,
    selected,
    remainder:
      rest.length === 0
        ? null
        : `${rest.length} more ${plural(rest.length, "setup", "setups")} ` +
          `${plural(rest.length, "carries", "carry")} ` +
          `${rest.reduce((sum, setup) => sum + setup.reviewed, 0)} reviewed ` +
          `${plural(rest.reduce((sum, setup) => sum + setup.reviewed, 0), "trade", "trades")}` +
          /* "Between them" needs a them. One setup carries its trades on its own. */
          `${rest.length === 1 ? "" : " between them"}.`,
    attributed: {
      n: attributed,
      of: quality.reviewed,
      /*
       * The second clause only where there is a rest. "All nine of your nine reviews" needs
       * no explanation of the ones left over, and printing one anyway would have a trader
       * hunting for trades that are not missing.
       */
      sentence:
        attributed >= quality.reviewed
          ? `Every one of your ${quality.reviewed} reviewed ` +
            `${plural(quality.reviewed, "trade", "trades")} could be attributed to a setup.`
          : `${attributed} of your ${quality.reviewed} reviewed ` +
            `${plural(quality.reviewed, "trade", "trades")} could be attributed to a setup. ` +
            `The other ${quality.reviewed - attributed} ` +
            `${plural(quality.reviewed - attributed, "was", "were")} reviewed against a plan ` +
            "Vertsai cannot name.",
    },
  };
}

export function setupRows(
  setups: readonly SetupFacts[],
  names: ReadonlyMap<string, string>,
): SetupRow[] {
  /* The engine returns these by reviewed count, so the busiest is already first. */
  const busiest = setups.reduce((most, setup) => Math.max(most, setup.reviewed), 0);

  return setups.map((setup) => {
    const name = names.get(setup.setupId);

    return {
      setupId: setup.setupId,
      name: name ?? REMOVED_SETUP,
      inPlaybook: name !== undefined,
      reviewed: setup.reviewed,
      followed: setup.adherence.yes,
      rate: setup.adherenceRate,
      percent: drawableFrom(setup.reviewed) ? percent(setup.adherenceRate) : null,
      sentence:
        `Followed on ${setup.adherence.yes} of ${setup.reviewed} reviewed ` +
        `${plural(setup.reviewed, "trade", "trades")}.`,
      /*
       * The verb stays. "14 / 17" beside a setup name could be read as trades won, which is the
       * one thing this figure must never be mistaken for.
       */
      compact: `${setup.adherence.yes} of ${setup.reviewed} followed`,
      segments: segmentsOf(
        [
          { key: "yes", label: ADHERENCE_LABELS.yes, n: setup.adherence.yes },
          { key: "partly", label: ADHERENCE_LABELS.partly, n: setup.adherence.partly },
          { key: "no", label: ADHERENCE_LABELS.no, n: setup.adherence.no },
        ],
        setup.reviewed,
      ),
      drawable: drawableFrom(setup.reviewed),
      extent: rate(setup.reviewed, busiest),
    };
  });
}

/* ─────────────────────────────────────────────────────────── what you notice ───── */

/**
 * What the trader said was going on, by frequency.
 *
 * ─── What the bars may and may not mean ────────────────────────────────────────────
 *
 * They are drawn against the most-named answer and carry exactly one meaning: how often each
 * word was chosen. Not a severity, not a cost, not a ranking of harm — Phase 4A attributes no
 * money to a factor, and the longest bar here is the most frequently named, never the worst.
 *
 * ─── Why "None" stands apart ───────────────────────────────────────────────────────
 *
 * It is not a fourteenth observation, it is the assertion that there were no others — the
 * review domain enforces exactly that. Ranked beside the named answers it would put "you
 * noticed nothing" into competition with "you noticed hesitation".
 */
export interface NoticedView {
  rows: { label: string; n: number; share: Rate }[];
  nothing: { n: number; sentence: string } | null;
  /** Its own denominator, which is never the review count. */
  basis: string;
  /** Reviews that gave no readable answer at all. */
  unanswered: string | null;
  peak: number;
}

export function noticedView(quality: QualityFacts): NoticedView | null {
  const named = namedFactors(quality);
  const nothing = quality.factors.none;
  if (named.length === 0 && nothing === 0) return null;

  const peak = named.reduce((most, entry) => Math.max(most, entry.n), 0);
  const silent = quality.reviewed - quality.factorsRead;
  return {
    rows: named.map((entry) => ({
      label: REVIEW_FACTOR_LABELS[entry.factor],
      n: entry.n,
      share: rate(entry.n, peak),
    })),
    nothing:
      nothing === 0
        ? null
        : {
            n: nothing,
            sentence:
              `${nothing} ${plural(nothing, "review", "reviews")} ` +
              `${plural(nothing, "says", "say")} nothing else affected the trade.`,
          },
    basis:
      `${quality.factorsRead} of ${quality.reviewed} ` +
      `${plural(quality.reviewed, "review", "reviews")} answered what they noticed.`,
    unanswered:
      silent <= 0
        ? null
        : `${silent} ${plural(silent, "review", "reviews")} ` +
          `${plural(silent, "carries", "carry")} no readable answer to this question, so ` +
          `${plural(silent, "it is", "they are")} counted nowhere above.`,
    peak,
  };
}

/* ──────────────────────────────────────────────────────────────── the record ───── */

export interface ActivityShape {
  periods: readonly { month: string; trades: number; reviewed: number }[];
  /** The tallest month. Every column is drawn against this and nothing else. */
  peak: number;
  from: string;
  to: string;
  trades: number;
  reviewed: number;
  /** Which columns open a calendar year, for a gridline and a label. */
  years: boolean[];
  /** What a screen reader is given in place of the drawing. */
  description: string;
}

/**
 * The window's months, ready to draw — or nothing, when there is no shape to draw.
 *
 * ─── A census, and emphatically not a trend ────────────────────────────────────────
 *
 * Nothing joins two months. No line, no axis of magnitude, no average, no arrow, and nothing
 * anywhere in this product narrates the difference between two of these figures. A month of
 * trading sits far below every floor in EVIDENCE; a stroke drawn between two census counts
 * would be the most persuasive wrong thing Vertsai could show somebody about themselves. If
 * this product is ever to say a trader's discipline is changing, that needs its own
 * eligibility rules, its own vetoes and its own tests in the engine — not a line drawn here.
 *
 * ─── Why a short window draws nothing ──────────────────────────────────────────────
 *
 * A shape over time needs time. Three months is three blocks, carrying nothing the date range
 * beside it does not already carry.
 */
export const ACTIVITY_MIN_MONTHS = 6;

export function activityShape(
  periods: readonly { month: string; trades: number; reviewed: number }[],
): ActivityShape | null {
  if (periods.length < ACTIVITY_MIN_MONTHS) return null;

  const from = periods[0]!.month;
  const to = periods[periods.length - 1]!.month;
  const peak = periods.reduce((most, period) => Math.max(most, period.trades), 0);
  if (peak === 0) return null;

  const trades = periods.reduce((sum, period) => sum + period.trades, 0);
  const reviewed = periods.reduce((sum, period) => sum + period.reviewed, 0);

  return {
    periods,
    peak,
    from,
    to,
    trades,
    reviewed,
    /* The first column is already named by the span beside it. */
    years: periods.map((period, index) => index > 0 && period.month.endsWith("-01")),
    description:
      `Trades in each of the ${periods.length} months from ${from} to ${to}, drawn against ` +
      `the busiest of them. ${trades} ${plural(trades, "trade", "trades")} in all, ` +
      `${reviewed} reviewed. Heights are relative, and nothing here compares one month ` +
      "with another.",
  };
}

/** The span the evidence covers, written the way trading days are written everywhere. */
export function windowSentence(window: EvidenceWindow): string | null {
  const { oldestTradingDay: oldest, newestTradingDay: newest } = window;
  if (oldest === null || newest === null) return null;
  return oldest === newest ? oldest : `${oldest} — ${newest}`;
}

/**
 * How much of the account was read.
 *
 * Truncation is stated rather than implied. A figure drawn from the most recent four hundred
 * trades of twelve hundred is a different claim from one drawn from all of them, and a trader
 * who is not told cannot know which they are reading.
 */
export function scopeSentence(window: EvidenceWindow): string {
  if (window.tradesTotal === 0) return "No trades recorded on this account yet.";

  if (window.truncated) {
    return `The most recent ${window.tradesRead} of ${window.tradesTotal} trades on this account.`;
  }

  return (
    `All ${window.tradesTotal} ${plural(window.tradesTotal, "trade", "trades")} ` +
    "on this account."
  );
}

export interface RecordView {
  span: string | null;
  scope: string;
  coverage: { segments: Segment[]; sentence: string; percent: string | null; drawable: boolean };
  activity: ActivityShape | null;
  /** Why the census is not drawn, when it is not. */
  activityNote: string | null;
}

export function recordView(facts: InsightFacts): RecordView {
  const { quality, window } = facts;
  const months = facts.activity.length;

  return {
    span: windowSentence(window),
    scope: scopeSentence(window),
    coverage: {
      segments: segmentsOf(
        [
          { key: "reviewed", label: "Reviewed", n: quality.reviewed },
          { key: "unreviewed", label: "Not reviewed", n: quality.trades - quality.reviewed },
        ],
        quality.trades,
      ),
      sentence:
        `${quality.reviewed} of ${quality.trades} ` +
        `${plural(quality.trades, "trade", "trades")} Vertsai read carry a review.`,
      percent: drawableFrom(quality.trades) ? percent(quality.coverage) : null,
      drawable: drawableFrom(quality.trades),
    },
    activity: activityShape(facts.activity),
    activityNote:
      activityShape(facts.activity) !== null
        ? null
        : months === 0
          ? "No trading days could be placed in time yet."
          : `A shape over time needs at least ${ACTIVITY_MIN_MONTHS} months of window. ` +
            `This one covers ${months} ${plural(months, "month", "months")}.`,
  };
}
