import { columnsFor, percent, plural } from "./insight-presentation.ts";
import {
  DEVELOPMENT_EVIDENCE,
  directionOf,
  type Baseline,
  type Development,
  type DevelopmentReading,
  type DevelopmentScope,
  type Measure,
} from "./development.ts";
import { REVIEW_FACTOR_LABELS, type ReviewFactor } from "./review.ts";
import type { Rate } from "./insights.ts";

/**
 * What a Development looks like, said in words.
 *
 * ─── Why every sentence in the phase lives in one pure module ──────────────────────
 *
 * Because the sentences are the product. Development's whole risk is tone: the difference
 * between "your hesitation rate improved by 30 points" and "you noted Hesitation on 40% of
 * the reviews before you started, and on 10% of the 40 since" is the difference between a
 * product that grades a trader and one that hands them their own record. That distinction
 * cannot be enforced in a component tree, where it would have to be re-remembered in every
 * branch; here it can be asserted in a test that reads no DOM.
 *
 * ─── The view is a union, so a refusal has nothing to render ───────────────────────
 *
 * Phase 5A refuses far more often than it speaks, and every refusal has a different reason.
 * Rather than hand a component the figures and a list of vetoes and trust it to withhold the
 * right ones, this returns one shape per outcome carrying only what that outcome may say. A
 * stale count arrives with no `since` at all; an unmeasured Development arrives with no
 * boundary. There is nothing to leak by mistake, which is the same argument Phase 4B's
 * findings make about a refused comparison surrendering its populations.
 *
 * ─── What is not here ──────────────────────────────────────────────────────────────
 *
 * No money, no percentage of anything being finished, no score, no streak, no verdict. The
 * strongest thing this module will say is that two rates are a stated distance apart against
 * a stated floor, and that the trader said they were working toward one of those directions.
 * What that means about them is theirs.
 */

/* ────────────────────────────────────────────────────────────────── grammar ───── */

const REVIEWS = (n: number) => `${n} ${plural(n, "review", "reviews")}`;

/**
 * The day a commitment was made, as a date rather than an elapsed count.
 *
 * Deliberately not "41 trading days ago". A trading day is only definable against an
 * account's timezone and boundary, and a Development that spans accounts has no single
 * answer — Phase 5A freezes an instant precisely because of that. A calendar date needs no
 * account, cannot disagree with itself, and is the thing the trader actually remembers.
 *
 * Formatted in UTC so the same record reads the same way wherever it is rendered. The
 * alternative would be a trader-level timezone, which this product does not have.
 */
export function startedOn(startedAt: string): string {
  const at = new Date(startedAt);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(at);
}

/** Where the trader is practising, in the words they chose it with. */
export function scopePhrase(scope: DevelopmentScope, accountName: string | null): string {
  if (scope.kind === "all") return "across all your trading";
  return accountName === null ? "in an account you no longer have" : `in ${accountName}`;
}

/* ───────────────────────────────────────────────────────────────── measures ───── */

/**
 * The three things Vertsai can count, in the words a trader already answers them in.
 *
 * `name` is what the creation screen offers and the page repeats back; `did` is the verb the
 * standing sentence is built from. Both come from the review's own labels, so the vocabulary
 * a trader meets after a trade is the vocabulary they choose a Development in — there is no
 * second glossary to learn.
 */
export interface MeasureWords {
  name: string;
  did: string;
  /** What Vertsai will do about it, said as a future fact rather than a setting. */
  willCount: string;
}

export function measureWords(measure: Measure): MeasureWords {
  switch (measure.kind) {
    case "factor":
      return {
        name: `How often you note ${REVIEW_FACTOR_LABELS[measure.factor]}`,
        did: `noted ${REVIEW_FACTOR_LABELS[measure.factor]} on`,
        willCount: `how often you note ${REVIEW_FACTOR_LABELS[measure.factor]}`,
      };
    case "adherence":
      return {
        name: `How often you followed your plan`,
        did: `followed your plan on`,
        willCount: `how often you say you followed your plan`,
      };
    case "execution":
      return {
        name: `How often your execution was clean`,
        did: `executed cleanly on`,
        willCount: `how often you say your execution was clean`,
      };
  }
}

/**
 * The four ways this question can be answered.
 *
 * ─── Why four, and not sixteen ─────────────────────────────────────────────────────
 *
 * A review asks three questions. Two of them have one answer each, and the third — what you
 * noticed — has a vocabulary of thirteen. Offering all sixteen as siblings presented a
 * vocabulary as though it were a menu, which is why the first trader to use it asked whether
 * it was multiple choice: sixteen equal boxes is the shape of a thing you tick several of.
 *
 * Collapsing the thirteen into the third option restores the shape of the real question. One
 * of four, where the fourth is choosing a word from the same list a review offers — which is
 * also exactly where a trader last met those words.
 *
 * ─── Why "I'll judge this myself" is one of the four ───────────────────────────────
 *
 * One of four is a choice. One of sixteen, sitting at the top of a list nobody else is in,
 * is a way out. A trader may be working on something real that no review answer reflects, and
 * the form must not make that feel like failing a step.
 */
export type MeasureChoiceValue = "adherence" | "execution" | "factor" | "none";

export interface MeasureChoice {
  value: MeasureChoiceValue;
  name: string;
  /** What choosing it means, in one line. Every option has one, including the last. */
  meaning: string;
  /** True for the one option that then asks which word. */
  picksFactor?: boolean;
}

export function measureChoices(): MeasureChoice[] {
  return [
    {
      value: "adherence",
      name: "Whether you followed your plan",
      meaning: "The first question every review asks you.",
    },
    {
      value: "execution",
      name: "How cleanly you executed",
      meaning: "The second question every review asks you.",
    },
    {
      value: "factor",
      name: "Something you noticed",
      meaning: "One word from the list a review offers you afterwards.",
      picksFactor: true,
    },
    {
      value: "none",
      name: "Nothing — this one is mine to judge",
      meaning: "Vertsai keeps the commitment and the day. It counts nothing and shows no figure.",
    },
  ];
}

/** The words a review offers, for the one option that asks which. */
export function factorChoices(
  factors: readonly ReviewFactor[],
): { value: ReviewFactor; label: string }[] {
  return factors.map((factor) => ({ value: factor, label: REVIEW_FACTOR_LABELS[factor] }));
}

/**
 * What the trader will be told, before they commit to it.
 *
 * ─── Why the form shows a sentence and not a setting ───────────────────────────────
 *
 * "How often you note Hesitation" is a label. "From today, Vertsai counts how often you note
 * Hesitation in your reviews" is what actually happens, and a trader reading the second one
 * cannot come away thinking they are ticking several boxes — a sentence has one subject.
 *
 * It is also where the loop gets taught, once, at the only moment it is genuinely the next
 * thing on the trader's mind: reviews, from today, are what move this.
 */
export function measureConsequence(measure: Measure | null): string {
  if (measure === null) {
    return (
      "Vertsai will hold what you wrote and the day you started it. Nothing gets counted, " +
      "and no figure will appear here — this one is yours to judge."
    );
  }
  return (
    `From today, Vertsai counts ${measureWords(measure).willCount} in the trades you review, ` +
    `and sets it beside what your reviews said before today.`
  );
}

/**
 * The measure a form describes, or the explicit absence of one.
 *
 * Two fields, because the third option asks a second question. Returned unvalidated: whether
 * this is a measure Vertsai will accept is the domain's decision, made in one place, and
 * repeating the rule here would be a second copy of it to drift.
 */
export function measureFromForm(choice: string, factor: string): unknown {
  if (choice === "adherence" || choice === "execution") return { kind: choice };
  if (choice === "factor") return { kind: "factor", factor };
  return null;
}

/* ─────────────────────────────────────────────────────────────── the header ───── */

export interface DevelopmentHeader {
  /** The trader's own words. The largest thing on the page, and not ours to edit. */
  title: string;
  startedOn: string;
  scope: string;
  /** Null for a Development Vertsai does not count. */
  measure: string | null;
}

export function header(
  development: Development,
  accountName: string | null,
): DevelopmentHeader {
  return {
    title: development.title,
    startedOn: startedOn(development.startedAt),
    scope: scopePhrase(development.scope, accountName),
    measure: development.measure === null ? null : measureWords(development.measure).name,
  };
}

/* ──────────────────────────────────────────────────────────── the boundary ───── */

/**
 * One side of the line the trader drew.
 *
 * `figure` is null where nothing was counted, never "0%" — Phase 4A's rate models that
 * distinction explicitly, and rendering an empty denominator as none-of-them would turn
 * "nothing yet" into a claim about the trader.
 */
export interface BoundarySide {
  label: string;
  figure: string | null;
  of: number;
  count: number;
  /** The counts written out, so the figure beside them can always be checked. */
  basis: string;
}

function side(label: string, value: Rate): BoundarySide {
  return {
    label,
    figure: percent(value),
    of: value.of,
    count: value.count,
    /*
     * "0 of 0 reviews" is exact and reads as a malfunction. An empty denominator is not a
     * count of nothing out of nothing; it is a stretch that has not started producing yet,
     * and the words should say which of those it is.
     */
    basis: value.of === 0 ? "No reviews yet." : `${value.count} of ${REVIEWS(value.of)}`,
  };
}

export interface BoundaryView {
  /** Frozen at the commitment. Absent where the record could not support one. */
  before: BoundarySide | null;
  /** Absent where the count is not currently trustworthy. */
  since: BoundarySide | null;
}

/* ──────────────────────────────────────────────────────────── what it says ───── */

/**
 * The single thing the page says about a Development, and the only thing it may.
 *
 * ─── Why one reason and not a list ─────────────────────────────────────────────────
 *
 * Phase 5A collects every veto, which is right for an engine — a test should be able to
 * assert which guardrail fired. A trader reading five reasons at once learns none of them.
 * So exactly one leads, chosen by `leading` below.
 */
export type Standing =
  | { kind: "unmeasured"; headline: string; body: string; bridge: string }
  | { kind: "recounting"; headline: string; body: string }
  | {
      kind: "waiting";
      headline: string;
      body: string;
      /** What the trader does next, and what it moves. Always present while accumulating. */
      next: Next;
      /** What was recorded on the frozen side, stated rather than left to be inferred. */
      beforeNote: string;
      have: number;
      needs: number;
      columns: number;
    }
  | { kind: "no-before"; headline: string; body: string; next: Next }
  | { kind: "settled"; headline: string; statement: string; body: string }
  | { kind: "moved"; statement: string; separation: string; intent: string };

/**
 * What moves this forward, said where the trader is looking when they wonder.
 *
 * ─── Why this exists at all ────────────────────────────────────────────────────────
 *
 * The first trader to use this started a Development, saw two honest refusals, and asked
 * "what is supposed to happen now?". Every word on the screen was true and none of it named
 * the loop the whole feature runs on: you keep trading, you review as you already do, and
 * those reviews are what lands here.
 *
 * It is one sentence and one link rather than a tutorial, because the trader is not missing
 * instructions — they are missing the connection between two things they already do. Naming
 * the connection once, in the place it pays off, is the whole fix.
 */
export interface Next {
  sentence: string;
  action: { label: string; href: string } | null;
}

const KEEP_REVIEWING: Next = {
  sentence:
    "Nothing here changes on its own. Trade as you were going to, review those trades the " +
    "way you always do, and each review you write from today lands on this side of the line.",
  action: { label: "Your trades", href: "/app/trades" },
};

/**
 * Which refusal leads.
 *
 * A permanent obstacle outranks a temporary one. Telling a trader they are "7 of 20 reviews"
 * toward a comparison their baseline can never support would be true and useless — they would
 * wait weeks for an answer that was already settled. So the baseline is named first, once,
 * and the waiting count is only offered where waiting is actually what stands in the way.
 */
function leading(reading: DevelopmentReading): Standing["kind"] {
  if (reading.vetoes.includes("counters-stale")) return "recounting";
  if (reading.vetoes.includes("no-baseline") || reading.vetoes.includes("baseline-too-thin")) {
    return "no-before";
  }
  if (reading.vetoes.includes("too-few-since")) return "waiting";
  if (reading.remarkable) return "moved";
  return "settled";
}

function statementOf(measure: Measure, before: Rate, since: Rate): string {
  const words = measureWords(measure);
  /* The second "reviews" is dropped on purpose — the sentence is read aloud, not parsed. */
  return (
    `You ${words.did} ${percent(before)} of the ${REVIEWS(before.of)} before you started, ` +
    `and on ${percent(since)} of the ${since.of} since.`
  );
}

/* ───────────────────────────────────────────────────────── the whole screen ───── */

export interface ActiveView {
  header: DevelopmentHeader;
  boundary: BoundaryView;
  standing: Standing;
  /** What the frozen half was drawn from. Absent where there is no frozen half. */
  provenance: Provenance | null;
  revision: number;
}

export interface Provenance {
  lines: string[];
  floors: string[];
}

/**
 * What the before was drawn from, kept where a trader can check it.
 *
 * Phase 5A freezes the window alongside the figure precisely so this can be answered later,
 * and a trader who imports years of history afterwards deserves to see why their before did
 * not move. One step away, behind a fold, exactly as Insights keeps its methodology.
 */
function provenanceOf(baseline: Baseline): Provenance {
  const window = baseline.window;
  const lines: string[] = [];

  lines.push(
    `Read ${REVIEWS(window.reviewsRead)} across ${window.tradesRead} ` +
      `${plural(window.tradesRead, "trade", "trades")}.`,
  );

  if (window.oldestTradingDay !== null && window.newestTradingDay !== null) {
    lines.push(`Covering ${window.oldestTradingDay} to ${window.newestTradingDay}.`);
  }

  if (window.truncated) {
    lines.push(
      `Your record went back further than this. Vertsai reads the most recent trades and ` +
        `says so rather than implying a lifetime.`,
    );
  }

  lines.push("Frozen when you started. Nothing you record now can move it.");

  return {
    lines,
    floors: [
      `At least ${REVIEWS(DEVELOPMENT_EVIDENCE.minBaseline)} before, to be a before.`,
      `At least ${REVIEWS(DEVELOPMENT_EVIDENCE.minSince)} since, before anything is said.`,
      `At least ${Math.round(DEVELOPMENT_EVIDENCE.minChange * 100)} points apart, to be worth saying.`,
      `Neither stretch smaller than a quarter of the other.`,
    ],
  };
}

/**
 * Everything the Development page draws, from the record and what Vertsai will say about it.
 *
 * A total function of its arguments: no clock, no session, no database. The account name is
 * passed in rather than looked up, so a scope that names an account the trader no longer has
 * is a phrase rather than a failure.
 */
export function activeView(
  development: Development,
  reading: DevelopmentReading | null,
  accountName: string | null,
): ActiveView {
  const head = header(development, accountName);
  const baseline = development.baseline;
  const usable = baseline !== null && baseline.state === "measured" ? baseline : null;

  /* Unmeasured: no boundary, no provenance, and nothing invented to fill either. */
  if (development.measure === null || reading === null) {
    return {
      header: head,
      boundary: { before: null, since: null },
      standing: {
        kind: "unmeasured",
        headline: "Vertsai is not counting this one.",
        body:
          `You said this is yours to judge. What Vertsai holds is the commitment and the day ` +
          `you made it — started ${head.startedOn}, ${head.scope}.`,
        bridge:
          "If something in your reviews would show this, you can start a new one that counts it.",
      },
      provenance: null,
      revision: development.revision,
    };
  }

  const kind = leading(reading);
  const before = reading.before === null ? null : side("Before", reading.before);
  const since = side("Since you started", reading.since);
  const provenance = usable === null ? null : provenanceOf(usable);

  if (kind === "recounting") {
    /* The frozen half is still true; the live half is withheld whole rather than qualified. */
    return {
      header: head,
      boundary: { before, since: null },
      standing: {
        kind: "recounting",
        headline: "Counting again.",
        body:
          "Vertsai is re-counting the reviews since you started. What it says here will be " +
          "back shortly, and what your record said before you started has not moved.",
      },
      provenance,
      revision: development.revision,
    };
  }

  if (kind === "no-before") {
    const of = baseline === null ? 0 : baseline.of;
    /*
     * Led by what is true rather than by what is missing.
     *
     * "There is no before to compare against" was the first thing a trader saw after
     * committing to something, and it reads as a fault report. The fact is the same either
     * way — Vertsai will not invent a before — but the sentence a trader meets should say
     * what their record will do, not what it failed to be.
     */
    return {
      header: head,
      boundary: { before: null, since },
      standing: {
        kind: "no-before",
        headline: "This one starts from a blank page.",
        body:
          (of === 0
            ? `You had no reviewed trades before today, so there is nothing for Vertsai to set ` +
              `this beside. `
            : `You had ${REVIEWS(of)} before today — too few for Vertsai to treat as a before. `) +
          `Nothing is wrong: what you record from here counts, and it stands on its own ` +
          `rather than against an earlier stretch.`,
        next: KEEP_REVIEWING,
      },
      provenance,
      revision: development.revision,
    };
  }

  if (kind === "waiting") {
    const have = reading.since.of;
    const needs = DEVELOPMENT_EVIDENCE.minSince;
    /*
     * "Not enough yet" is the right fact and the wrong first sentence. At nought reviews it
     * is the very first thing a trader reads after committing, and enough for what is
     * exactly the question they cannot answer. So the headline says what the page is waiting
     * for, and the reviews already frozen on the other side are named rather than left to be
     * found in a fold.
     */
    return {
      header: head,
      boundary: { before, since },
      standing: {
        kind: "waiting",
        headline:
          have === 0
            ? "Nothing on this side of the line yet."
            : "Still filling in.",
        body:
          `Vertsai will not weigh a stretch this short against what came before it. At ` +
          `${REVIEWS(needs)} it has enough to say whether anything moved.`,
        next: KEEP_REVIEWING,
        beforeNote: `Your before is already recorded: ${reading.before!.count} of ${REVIEWS(reading.before!.of)}.`,
        have,
        needs,
        columns: columnsFor(needs),
      },
      provenance,
      revision: development.revision,
    };
  }

  const statement = statementOf(development.measure, reading.before!, reading.since);

  if (kind === "settled") {
    return {
      header: head,
      boundary: { before, since },
      standing: {
        kind: "settled",
        headline: "Nothing much has moved.",
        statement,
        body: reading.vetoes.includes("windows-imbalanced")
          ? `The two stretches are still too different in size to weigh against each other. ` +
            `That settles itself as you keep reviewing.`
          : `The two are closer together than Vertsai will call a change.`,
      },
      provenance,
      revision: development.revision,
    };
  }

  return {
    header: head,
    boundary: { before, since },
    standing: {
      kind: "moved",
      statement,
      separation:
        `${Math.round(Math.abs(reading.change!) * 100)} points apart, against a floor of ` +
        `${Math.round(DEVELOPMENT_EVIDENCE.minChange * 100)}.`,
      intent: `You were working toward ${directionOf(development.measure)} of it.`,
    },
    provenance,
    revision: development.revision,
  };
}

/* ──────────────────────────────────────────────────────── nothing running ───── */

export interface EmptyView {
  headline: string;
  argument: string;
  apart: string;
  /** The two halves of the line, explained before there is anything on it. */
  beforeNote: string;
  sinceNote: string;
  /** Shown only to a trader with nothing to draw a before from, so it is never a dead end. */
  withoutHistory: string | null;
  /**
   * Said only to somebody who has just ended one.
   *
   * Without it, finishing a Development drops the trader onto a screen identical to the one
   * a brand-new account sees, which reads as though the thing they just finished never
   * happened — and leaves the single most useful fact, that they may now start another,
   * entirely unsaid.
   */
  justEnded: string | null;
}

/**
 * The page before there is anything on it.
 *
 * Answered from whether the trader has recorded a trade rather than whether they have
 * reviewed one: a review can only exist for a trade, so no trades is the one state where
 * "there will be no before" is certain, and certainty is the only thing worth spending a
 * read on here.
 */
export function emptyView(hasTrades: boolean, justEnded = false): EmptyView {
  return {
    headline: "One thing at a time.",
    argument:
      "Twenty weaknesses is not feedback, it is noise. Choose the one thing you are working " +
      "on, and Vertsai will mark the day you started it.",
    apart:
      "Insights reads your record. This is where you decide what to change about it — and " +
      "because Vertsai knows when you decided, before and after mean something.",
    beforeNote: "What your reviews said up to the day you start.",
    sinceNote: "What they say from that day on.",
    withoutHistory: hasTrades
      ? null
      : "You have not recorded a trade yet. You can still start something — it simply will " +
        "not have a before to measure against.",
    justEnded: justEnded
      ? "That one is closed and kept. You are working on nothing in particular right now, " +
        "which means you can pick the next thing whenever you are ready."
      : null,
  };
}

/* ───────────────────────────────────────────────────────────── what ended ───── */

export interface EndedView {
  title: string;
  /** "Completed" or "Retired" — both ordinary, neither a failure. */
  ending: string;
  /** What that ending meant, so the two are told apart without a glossary. */
  meaning: string;
  endedOn: string;
  note: string | null;
}

/**
 * The one Development a trader ended most recently.
 *
 * Deliberately thin: what they called it, how it ended, when, and anything they wrote. No
 * figures, because a finished Development's numbers belong with the history Phase 5F will
 * build and quoting them here would be that feature arriving without its context.
 */
export function endedView(development: Development): EndedView | null {
  if (development.state === "active" || development.closedAt === null) return null;
  const completed = development.state === "completed";
  return {
    title: development.title,
    ending: completed ? "Completed" : "Retired",
    /*
     * The distinction, carried with the record rather than only offered at the moment of
     * choosing. A trader coming back weeks later should be able to tell which of the two
     * they did without remembering the wording of a button.
     */
    meaning: completed
      ? "You worked on it and called it done."
      : "You stopped working on it without calling it done.",
    endedOn: startedOn(development.closedAt),
    note: development.closingNote,
  };
}

/* ────────────────────────────────────────────────────────────────── on Home ───── */

export type PanelView =
  | { kind: "none"; headline: string; body: string }
  | { kind: "active"; title: string; line: string };

/**
 * What Home says about the thing a trader is working on.
 *
 * One sentence of theirs and one line of standing. Home answers "what am I working on, and
 * is there anything to see"; the Development page answers "what does the evidence say". A
 * panel that drew the instrument as well would make the page a place to visit rather than
 * the place the answer lives.
 */
export function panelView(
  development: Development | null,
  reading: DevelopmentReading | null,
): PanelView {
  if (development === null) {
    return {
      kind: "none",
      headline: "One thing at a time.",
      body:
        "Choose the one thing you are working on, and Vertsai will mark the day you started " +
        "it — so what happens afterwards can be weighed against what came before.",
    };
  }

  if (development.measure === null || reading === null) {
    return {
      kind: "active",
      title: development.title,
      line: `Started ${startedOn(development.startedAt)}. Yours to judge.`,
    };
  }

  if (reading.vetoes.includes("counters-stale")) {
    return { kind: "active", title: development.title, line: "Counting again." };
  }

  if (reading.remarkable) {
    const words = measureWords(development.measure);
    return {
      kind: "active",
      title: development.title,
      line:
        `You ${words.did} ${percent(reading.before!)} of ${REVIEWS(reading.before!.of)} before, ` +
        `and ${percent(reading.since)} of ${REVIEWS(reading.since.of)} since.`,
    };
  }

  if (reading.since.of < DEVELOPMENT_EVIDENCE.minSince) {
    return {
      kind: "active",
      title: development.title,
      line: `${reading.since.of} of ${DEVELOPMENT_EVIDENCE.minSince} reviews since you started.`,
    };
  }

  /*
   * No scope phrase here, and so no account to look up. Home says what a trader is working
   * on and whether there is anything to see; where they are practising is a fixed property
   * of the Development and belongs on the page that owns it. Repeating it would cost Home a
   * read for a fact it does not need.
   */
  return { kind: "active", title: development.title, line: "Nothing much has moved yet." };
}

/* ────────────────────────────────────────────────────────────── the form ───── */

export interface DevelopmentFieldErrors {
  title?: string;
  measure?: string;
  scope?: string;
}

export interface DevelopmentFormState {
  errors: DevelopmentFieldErrors;
  message: string | null;
  /** The Development moved underneath this form; reload before saving again. */
  conflict?: boolean;
}

export const EMPTY_DEVELOPMENT_FORM_STATE: DevelopmentFormState = { errors: {}, message: null };
