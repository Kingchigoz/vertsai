import { MARKET_SPECS, isMarket, type Market } from "./markets.ts";
import { MAX_SCREENSHOT_BYTES, SCREENSHOT_TYPES, formatBytes } from "./screenshots.ts";

/**
 * A setup: what the trader was supposed to do.
 *
 * Trades record what happened. A setup records what was meant to happen, written while
 * calm and before the money was on. Vertsai's whole argument lives in the distance
 * between those two records — a profitable trade can be badly executed and a losing one
 * can be a setup taken perfectly — so the two are stored separately and neither is
 * derived from the other.
 *
 * ─── Why rules are a list of objects and not a block of text ───────────────────────
 *
 * A textarea is easier to build and worthless afterwards. "What did I break?" cannot be
 * answered against a paragraph, and the next phase of this product is exactly that
 * question. So each rule is its own record with its own identity, and the identity is
 * not the words: a trader who rewrites "wait for confirmation" as "only enter after
 * confirmation prints" has clarified one rule, not replaced it with another. Anything
 * that later points at a rule points at its id.
 *
 * ─── The sections are a sequence ───────────────────────────────────────────────────
 *
 * Recognise, enter, size, manage, exit — with invalidation sitting beside the entry
 * because it is the other half of the same judgement, and risk sitting immediately
 * after it because the two are one decision: where the idea is wrong decides what the
 * position may cost, and a size chosen before the invalidation is a size chosen from
 * hope. Conditions and Entry are deliberately not merged either: a setup can be present
 * on the screen long before anything permits a trade, and collapsing the two would lose
 * the most common way a trader gets hurt, which is entering a real setup early.
 */
export const RULE_SECTIONS = [
  "conditions",
  "entry",
  "invalidation",
  "risk",
  "management",
  "exit",
] as const;

export type RuleSection = (typeof RULE_SECTIONS)[number];

export interface RuleSectionSpec {
  id: RuleSection;
  label: string;
  /** The question the section answers, shown once above its rules. */
  helper: string;
  /** The label on its add button. */
  addLabel: string;
  placeholder: string;
}

export const RULE_SECTION_SPECS: Record<RuleSection, RuleSectionSpec> = {
  conditions: {
    id: "conditions",
    label: "Conditions",
    helper: "What needs to be true before this becomes your setup?",
    addLabel: "Add condition",
    placeholder: "Extended move",
  },
  entry: {
    id: "entry",
    label: "Entry",
    helper: "What has to happen before you are allowed to enter?",
    addLabel: "Add entry rule",
    placeholder: "Wait for confirmation",
  },
  invalidation: {
    id: "invalidation",
    label: "Invalidation",
    helper: "What tells you the idea is wrong — or that this is no longer your setup?",
    addLabel: "Add invalidation rule",
    placeholder: "Reclaims key level",
  },
  risk: {
    id: "risk",
    label: "Risk / Position Size",
    helper: "How much are you willing to risk, and what determines your size?",
    addLabel: "Add risk rule",
    placeholder: "Risk a fixed percentage per trade",
  },
  management: {
    id: "management",
    label: "Management",
    helper: "Once you're in, how should the trade be managed?",
    addLabel: "Add management rule",
    placeholder: "Add only at planned confirmation",
  },
  exit: {
    id: "exit",
    label: "Exit / Take Profit",
    helper: "What tells you to reduce or leave the position?",
    addLabel: "Add exit rule",
    placeholder: "Take partial at target",
  },
};

/**
 * One rule.
 *
 * The id is generated once and never changes, including when the text is rewritten.
 * Order is the order of the array — a separate position field would be a second source
 * of truth for the same fact, and the two would eventually disagree.
 */
export interface SetupRule {
  id: string;
  text: string;
}

export type SetupRules = Record<RuleSection, SetupRule[]>;

/**
 * A setup can describe both sides of a market; a trade is only ever one of them.
 *
 * Kept separate from the trade Direction type for that reason, rather than widening the
 * one the engine derives from fills.
 */
export const SETUP_DIRECTIONS = ["long", "short", "both"] as const;
export type SetupDirection = (typeof SETUP_DIRECTIONS)[number];

export const SETUP_DIRECTION_LABELS: Record<SetupDirection, string> = {
  long: "Long",
  short: "Short",
  both: "Both",
};

/**
 * Archived, not deleted.
 *
 * A setup a trader has stopped trading is still the explanation for every trade they
 * took with it. Removing it would orphan that history the moment trades start pointing
 * at setups, so retiring one is a status change and the record stays whole.
 */
export type SetupStatus = "active" | "archived";

export interface Setup {
  id: string;
  /** Optimistic concurrency token; incremented by each repository update. */
  revision: number;

  name: string;
  market: Market;
  direction: SetupDirection;
  description: string | null;

  status: SetupStatus;
  rules: SetupRules;

  createdAt: string;
  updatedAt: string;
  /** When it was retired, or null while it is still traded. */
  archivedAt: string | null;

  /**
   * How the trader describes and files the setup in their Playbook.
   *
   * Optional on the type, always present on a setup read from storage. It is descriptive
   * metadata that belongs to the setup alone: it is never frozen into a trade's revision
   * (freezeSetup copies only what a trade was bound to), and nothing on the Trades side
   * reads it. Optional so every existing construction of a Setup still type-checks.
   */
  details?: SetupDetails;
  /** Pinned by the trader. Not part of the definition, so it never moves the revision. */
  favorite?: boolean;
}

/* ─────────────────────────────────────────────────────────── the Playbook card ───── */

/**
 * The chart timeframes a setup is traded on. A fixed vocabulary, so the Playbook can
 * filter by it; the order is the order they are offered and shown in.
 */
export const SETUP_TIMEFRAMES = [
  "1m", "2m", "3m", "5m", "10m", "15m", "30m", "1h", "2h", "4h", "Daily",
] as const;
export type SetupTimeframe = (typeof SETUP_TIMEFRAMES)[number];

/** Offered, never imposed: a trader may type a style of their own. */
export const TRADING_STYLE_SUGGESTIONS = ["Scalp", "Day Trade", "Swing", "Position"] as const;

export interface SetupDetails {
  /** The trader's own category for it: "Breakout", "Reversal". User-defined. */
  setupType: string | null;
  tradingStyle: string | null;
  timeframes: SetupTimeframe[];
  /** When the setup is at its best, in the trader's own tags. */
  bestConditions: string[];
  /** When it should be left alone. */
  avoidWhen: string[];
  /** Personal notes, apart from the description. */
  notes: string | null;
}

export const EMPTY_SETUP_DETAILS: SetupDetails = {
  setupType: null,
  tradingStyle: null,
  timeframes: [],
  bestConditions: [],
  avoidWhen: [],
  notes: null,
};

/** A setup's details, empty where it predates them. */
export function detailsOf(setup: Pick<Setup, "details">): SetupDetails {
  return setup.details ?? EMPTY_SETUP_DETAILS;
}

export const MAX_SETUP_LABEL = 40;

/**
 * A setup type is a short category the Playbook files and filters by (Breakout, Failed
 * breakout, Pullback), not a description of the setup. 20 characters holds a real category
 * and turns sentences away. Enforced here, on every save, and again by the repository.
 *
 * Types saved before this limit (up to MAX_SETUP_LABEL) are still read and shown, never
 * rewritten by being viewed; the trader shortens one the next time they save the setup.
 */
export const MAX_SETUP_TYPE = 20;

/**
 * A condition tag names a condition (High volume, Above VWAP, Choppy), not a sentence. 20
 * characters fits one whole chip on the narrowest four-across card.
 */
export const MAX_SETUP_TAG = 20;
export const MAX_SETUP_TAGS = 12;
export const MAX_SETUP_NOTES = 2000;

/** Trimmed, with runs of whitespace collapsed: "  day   trade " is "day trade". */
export function normaliseLabel(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

/**
 * The spelling a label should be stored under.
 *
 * A trader typing "breakout" when "Breakout" already exists means the same type, so the
 * existing spelling wins and the Playbook does not fill up with near-duplicates that
 * split one filter into two.
 */
export function reuseLabel(value: string, known: readonly string[]): string {
  const match = known.find((label) => label.toLowerCase() === value.toLowerCase());
  return match ?? value;
}

/** Distinct labels, case-insensitively, first spelling kept, sorted for a menu. */
export function distinctLabels(values: readonly (string | null | undefined)[]): string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    const label = normaliseLabel(value);
    if (label !== "" && !seen.has(label.toLowerCase())) seen.set(label.toLowerCase(), label);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function isSetupTimeframe(value: unknown): value is SetupTimeframe {
  return typeof value === "string" && (SETUP_TIMEFRAMES as readonly string[]).includes(value);
}

/** Tags as submitted: normalised, de-duplicated case-insensitively, blanks dropped. */
function readTags(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [];
  const out: string[] = [];
  for (const raw of list) {
    const tag = normaliseLabel(raw);
    if (tag !== "" && !out.some((existing) => existing.toLowerCase() === tag.toLowerCase())) {
      out.push(tag);
    }
  }
  return out;
}

/**
 * The small, serializable part of a setup that the Trade form's picker needs.
 *
 * This projection lives in the shared domain module rather than the Client Component
 * that renders the form. Server Components prepare it before crossing the React
 * boundary, and the setup's rules never enter the browser just to render one option.
 */
export interface TradeFormSetup {
  id: string;
  name: string;
  market: Market;
  direction: SetupDirection;
  status: SetupStatus;
}

export function toTradeFormSetup(
  setup: Pick<Setup, "id" | "name" | "market" | "direction" | "status">,
): TradeFormSetup {
  return {
    id: setup.id,
    name: setup.name,
    market: setup.market,
    direction: setup.direction,
    status: setup.status,
  };
}

/**
 * A setup's definition, frozen at the moment a trade was filed under it.
 *
 * ─── Why a copy exists at all ──────────────────────────────────────────────────────
 *
 * `revision` on the setup is an optimistic-concurrency token: it says *that* the
 * definition changed, never *what* it said. updateSetup overwrites `rules` in place, so
 * a trade holding {setupId, revision: 3} names a definition that no longer exists
 * anywhere once the setup reaches revision 4 — and the one question this whole
 * relationship exists to answer is "what was I supposed to do, at the time".
 *
 * So the definition is frozen once, under the setup, the first time a trade is filed
 * against that revision. Not on every setup edit: a revision nobody traded is a draft
 * nobody needs to reconstruct. Not on the trade: a trade document would then carry a
 * copy of up to two hundred and forty rules into every list query that reads it.
 *
 * A revision's definition is identical for every Trade that uses it — the revision
 * moves on every definition edit. The first association creates the snapshot and its
 * capturedAt; later associations validate and reuse that record without rewriting it.
 */
export interface SetupRevision {
  setupId: string;
  revision: number;

  name: string;
  market: Market;
  direction: SetupDirection;
  description: string | null;
  rules: SetupRules;

  /** When this definition was first frozen. Not when the setup was edited. */
  capturedAt: string;
}

/** The frozen form of a setup as it stands. Pure; the repository does the writing. */
export function freezeSetup(setup: Setup, capturedAt: string): SetupRevision {
  return {
    setupId: setup.id,
    revision: setup.revision,
    name: setup.name,
    market: setup.market,
    direction: setup.direction,
    description: setup.description,
    rules: Object.fromEntries(
      RULE_SECTIONS.map((section) => [
        section,
        setup.rules[section].map((rule) => ({ ...rule })),
      ]),
    ) as SetupRules,
    capturedAt,
  };
}

/** Whether two records describe the same revision, excluding capture metadata. */
export function sameSetupDefinition(
  left: Pick<SetupRevision, "setupId" | "revision" | "name" | "market" | "direction" | "description" | "rules">,
  right: Pick<SetupRevision, "setupId" | "revision" | "name" | "market" | "direction" | "description" | "rules">,
): boolean {
  if (
    left.setupId !== right.setupId ||
    left.revision !== right.revision ||
    left.name !== right.name ||
    left.market !== right.market ||
    left.direction !== right.direction ||
    left.description !== right.description
  ) {
    return false;
  }

  return RULE_SECTIONS.every((section) => {
    const a = left.rules[section];
    const b = right.rules[section];
    return a.length === b.length && a.every((rule, index) => {
      const candidate = b[index];
      return candidate?.id === rule.id && candidate.text === rule.text;
    });
  });
}

/**
 * Whether a setup can hold a trade that went this way.
 *
 * Shared by the picker and repository. The picker keeps incompatible choices out of
 * the ordinary path; the repository repeats the check because a submitted setup id is
 * untrusted. A setup marked Both is compatible with either trade direction.
 */
export function setupSuitsTrade(
  setup: Pick<Setup, "market" | "direction">,
  context: { market?: string; direction?: string },
): boolean {
  if (context.market && context.market !== setup.market) return false;
  if (
    context.direction &&
    setup.direction !== "both" &&
    context.direction !== setup.direction
  ) {
    return false;
  }
  return true;
}

/* ─────────────────────────────────────────────────────────────── limits ───── */

export const MAX_SETUP_NAME = 80;
/**
 * A description is the setup in one line, shown on its card and at the top of its page.
 * The thinking behind it belongs in Personal notes, which has room for it. Older, longer
 * descriptions are still read and shown; they are only held to this when saved.
 */
export const MAX_SETUP_DESCRIPTION = 80;
export const MAX_RULE_TEXT = 300;
/** Per section. A playbook entry longer than this has become a document, not a rule set. */
export const MAX_RULES_PER_SECTION = 40;

export function emptyRules(): SetupRules {
  return { conditions: [], entry: [], invalidation: [], risk: [], management: [], exit: [] };
}

/** Every rule across every section, for the "18 rules" line on a setup's card. */
export function countRules(rules: SetupRules): number {
  return RULE_SECTIONS.reduce((total, section) => total + rules[section].length, 0);
}

export function hasAnyRule(rules: SetupRules): boolean {
  return countRules(rules) > 0;
}

/* ──────────────────────────────────────────────────────── rule editing ───── */

/**
 * The rule-list operations, as functions over immutable arrays.
 *
 * Kept out of the component so reordering can be reasoned about and tested without a
 * browser. Each returns a new array; nothing here mutates what it was given.
 */
export function addRule(rules: readonly SetupRule[], rule: SetupRule): SetupRule[] {
  return [...rules, rule];
}

export function editRule(
  rules: readonly SetupRule[],
  id: string,
  text: string,
): SetupRule[] {
  return rules.map((rule) => (rule.id === id ? { ...rule, text } : rule));
}

export function removeRule(rules: readonly SetupRule[], id: string): SetupRule[] {
  return rules.filter((rule) => rule.id !== id);
}

/**
 * Moves one rule by an offset, clamped at the ends.
 *
 * Clamped rather than refused: a trader pressing "up" on the first rule has expressed
 * an intention that is already satisfied, and an error for it would be pedantry.
 */
export function moveRule(rules: readonly SetupRule[], id: string, offset: number): SetupRule[] {
  return moveItem(rules, rules.findIndex((rule) => rule.id === id), offset);
}

/**
 * Moves one item by an offset, clamped at the ends.
 *
 * Generic because the editing form holds drafts with their own local keys rather than
 * stored rules, and it must reorder them with exactly the logic that reorders the real
 * thing — two implementations of "move up" would eventually disagree about an edge.
 *
 * An index outside the list returns a copy unchanged rather than throwing: a stale
 * click is not an error worth interrupting anybody for.
 */
export function moveItem<T>(items: readonly T[], from: number, offset: number): T[] {
  if (from < 0 || from >= items.length) return [...items];

  const to = Math.max(0, Math.min(items.length - 1, from + offset));
  if (to === from) return [...items];

  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/* ─────────────────────────────────────────────────────────── validation ───── */

export interface SetupInput {
  name: string;
  market: string;
  direction: string;
  description: string;
  rules: Record<string, { id: string; text: string }[]>;
  /** The Playbook's descriptive fields. Absent from older callers, which is not an error. */
  details?: {
    setupType?: string;
    tradingStyle?: string;
    timeframes?: string[];
    bestConditions?: string[];
    avoidWhen?: string[];
    notes?: string;
  };
}

export interface SetupDraft {
  name: string;
  market: Market;
  direction: SetupDirection;
  description: string | null;
  rules: SetupRules;
  /** Present when the form submitted them; an update without them leaves them as they were. */
  details?: SetupDetails;
}

export type SetupFieldErrors = Partial<
  Record<
    | "name"
    | "market"
    | "direction"
    | "description"
    | "rules"
    | "setupType"
    | "tradingStyle"
    | "timeframes"
    | "bestConditions"
    | "avoidWhen"
    | "notes",
    string
  >
>;

export type SetupValidation =
  | { ok: true; draft: SetupDraft }
  | { ok: false; errors: SetupFieldErrors };

export interface SetupFormState {
  errors: SetupFieldErrors;
  message: string | null;
  /** The setup moved underneath this form; reload before saving again. */
  conflict?: boolean;
  /**
   * Set when a new setup was created and the form still has a chart to upload into it.
   * The form uploads, then opens the setup; without a pending chart the action redirects.
   */
  createdId?: string;
}

export const EMPTY_SETUP_FORM_STATE: SetupFormState = { errors: {}, message: null };

/**
 * Validates what a trader submitted.
 *
 * Blank rules are dropped rather than reported. A trader who pressed "add condition"
 * and then thought better of it has left an empty box, not made a mistake, and refusing
 * the whole form over it would be the product arguing with them.
 *
 * Everything else that is required is required: a setup without a name cannot be found
 * again, and one without a market or a direction cannot be compared to a trade later.
 */
export function validateSetupInput(input: SetupInput): SetupValidation {
  const errors: SetupFieldErrors = {};

  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name === "") errors.name = "Give this setup a name you will recognise.";
  else if (name.length > MAX_SETUP_NAME) {
    errors.name = `Names are at most ${MAX_SETUP_NAME} characters.`;
  }

  if (!isMarket(input.market)) errors.market = "Choose the market this setup trades.";

  if (!isSetupDirection(input.direction)) {
    errors.direction = "Choose long, short, or both.";
  }

  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (description.length > MAX_SETUP_DESCRIPTION) {
    errors.description = `Keep the description to ${MAX_SETUP_DESCRIPTION} characters. Put the detail in Personal notes.`;
  }

  const rules = emptyRules();
  for (const section of RULE_SECTIONS) {
    const submitted = Array.isArray(input.rules?.[section]) ? input.rules[section] : [];

    for (const rule of submitted) {
      const text = typeof rule?.text === "string" ? rule.text.trim() : "";
      if (text === "") continue;

      if (text.length > MAX_RULE_TEXT) {
        errors.rules = `Each rule is at most ${MAX_RULE_TEXT} characters.`;
        continue;
      }
      if (rules[section].length >= MAX_RULES_PER_SECTION) {
        errors.rules = `Each section holds at most ${MAX_RULES_PER_SECTION} rules.`;
        break;
      }

      rules[section].push({ id: isRuleId(rule?.id) ? rule.id : "", text });
    }
  }

  const details = input.details ? readDetails(input.details, errors) : undefined;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    draft: {
      name,
      market: input.market as Market,
      direction: input.direction as SetupDirection,
      description: description === "" ? null : description,
      rules,
      ...(details ? { details } : {}),
    },
  };
}

/** The descriptive fields, checked against the same kind of limits the rest of a setup has. */
function readDetails(input: NonNullable<SetupInput["details"]>, errors: SetupFieldErrors): SetupDetails {
  const label = (value: unknown, field: "setupType" | "tradingStyle"): string | null => {
    const text = normaliseLabel(value);
    const max = field === "setupType" ? MAX_SETUP_TYPE : MAX_SETUP_LABEL;
    if (text.length > max) {
      errors[field] =
        field === "setupType"
          ? `Keep the setup type to ${MAX_SETUP_TYPE} characters, e.g. Breakout or Pullback.`
          : `At most ${max} characters.`;
    }
    return text === "" ? null : text;
  };

  const tags = (value: unknown, field: "bestConditions" | "avoidWhen"): string[] => {
    const list = readTags(value);
    if (list.some((tag) => tag.length > MAX_SETUP_TAG)) {
      errors[field] = `Keep each tag to ${MAX_SETUP_TAG} characters, e.g. High volume.`;
    } else if (list.length > MAX_SETUP_TAGS) {
      errors[field] = `At most ${MAX_SETUP_TAGS} tags.`;
    }
    return list;
  };

  const submitted = Array.isArray(input.timeframes) ? input.timeframes : [];
  if (submitted.some((value) => !isSetupTimeframe(value))) {
    errors.timeframes = "Choose timeframes from the list.";
  }
  /* Stored in the list's own order, so "5m, 15m" reads the same wherever it is shown. */
  const timeframes = SETUP_TIMEFRAMES.filter((timeframe) => submitted.includes(timeframe));

  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  if (notes.length > MAX_SETUP_NOTES) {
    errors.notes = `Notes are at most ${MAX_SETUP_NOTES} characters.`;
  }

  return {
    setupType: label(input.setupType, "setupType"),
    tradingStyle: label(input.tradingStyle, "tradingStyle"),
    timeframes,
    bestConditions: tags(input.bestConditions, "bestConditions"),
    avoidWhen: tags(input.avoidWhen, "avoidWhen"),
    notes: notes === "" ? null : notes,
  };
}

export function isSetupDirection(value: unknown): value is SetupDirection {
  return typeof value === "string" && (SETUP_DIRECTIONS as readonly string[]).includes(value);
}

export function isSetupStatus(value: unknown): value is SetupStatus {
  return value === "active" || value === "archived";
}

export function isRuleSection(value: unknown): value is RuleSection {
  return typeof value === "string" && (RULE_SECTIONS as readonly string[]).includes(value);
}

/** Ids are server-generated; this keeps a supplied one out of anything that matters. */
export function isRuleId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

/**
 * What a setup's identity is allowed to look like.
 *
 * The same rule the setup repository enforces on the document id, stated here so the
 * parts of the domain that cannot import a server-only module — provenance, above all —
 * validate a setup id against the real definition rather than a second, laxer one that
 * happens to live nearer to them.
 */
export function isSetupId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

/**
 * What a setup's revision is allowed to be.
 *
 * Revisions begin at 1 and only ever count upward. A zero or a negative names a
 * definition that has never existed, so it is not a weaker piece of evidence about which
 * rules a trader was following — it is not evidence at all.
 */
export function isSetupRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

/** "Stocks · Short", the one line that identifies a setup in a list. */
export function describeSetup(setup: Pick<Setup, "market" | "direction">): string {
  // The market's own label, so Playbook says "CFDs" exactly as Trades does.
  const market = MARKET_SPECS[setup.market]?.label ?? setup.market;
  return `${market} · ${SETUP_DIRECTION_LABELS[setup.direction]}`;
}


/* ────────────────────────────────────────────────────────────── examples ───── */

/**
 * What a chart is an example of.
 *
 * Two values, and the second one carries the argument the whole product is built on: a
 * setup that lost money was not necessarily a bad setup. A trader who can only label an
 * example "good" or "bad" is being pushed to grade their process by its outcome, which
 * is the habit Vertsai exists to break.
 *
 * More kinds — missed, marginal, counterfeit — belong to a later phase. Two is enough
 * to make the distinction that matters and few enough that neither is a dumping ground.
 */
export const EXAMPLE_CLASSIFICATIONS = ["textbook", "valid-didnt-work"] as const;
export type ExampleClassification = (typeof EXAMPLE_CLASSIFICATIONS)[number];

export const EXAMPLE_CLASSIFICATION_LABELS: Record<ExampleClassification, string> = {
  textbook: "Textbook example",
  "valid-didnt-work": "Valid setup — didn't work",
};

/**
 * The same two values, short enough to sit side by side on a thumbnail.
 *
 * The full labels stay the accessible name and the tooltip; these are what fits on a
 * card without wrapping into three lines and pushing the chart around.
 */
export const EXAMPLE_CLASSIFICATION_SHORT_LABELS: Record<ExampleClassification, string> = {
  textbook: "Textbook example",
  "valid-didnt-work": "Valid — didn't work",
};

export const EXAMPLE_CLASSIFICATION_MEANING: Record<ExampleClassification, string> = {
  textbook: "This is what the setup looks like when it is exactly right.",
  "valid-didnt-work":
    "The setup was real and correctly taken. The market simply did something else.",
};

/** Room for a sentence explaining the chart, not for a second description of the setup. */
export const MAX_EXAMPLE_CAPTION = 280;

/** The same cap a trade's screenshots have; a setup is defined by a few charts, not an album. */
export const MAX_EXAMPLES_PER_SETUP = 20;

export function isExampleClassification(value: unknown): value is ExampleClassification {
  return (
    typeof value === "string" && (EXAMPLE_CLASSIFICATIONS as readonly string[]).includes(value)
  );
}

export type CaptionCheck =
  | { ok: true; caption: string | null }
  | { ok: false; message: string };

/** Trimmed, and an emptied caption is no caption — the same rule a trade's note follows. */
export function checkCaption(value: unknown): CaptionCheck {
  if (value === null || value === undefined) return { ok: true, caption: null };
  if (typeof value !== "string") return { ok: false, message: "That caption could not be read." };

  if (value.length > MAX_EXAMPLE_CAPTION) {
    return {
      ok: false,
      message: `Captions are at most ${MAX_EXAMPLE_CAPTION} characters.`,
    };
  }

  const trimmed = value.trim();
  return { ok: true, caption: trimmed === "" ? null : trimmed };
}

/**
 * The one chart that stands for a setup in a list.
 *
 * A textbook example wins, because a library is scanned to recognise something and the
 * clearest instance is what makes it recognisable. A setup with only losing examples
 * still gets a cover rather than a blank space — that chart is a real instance of the
 * setup, which is the whole reason the second classification exists.
 *
 * Returns null when there is nothing to show, and the card stays as it was.
 */
export function pickCoverExample<T extends { classification: ExampleClassification }>(
  examples: readonly T[],
): T | null {
  return examples.find((example) => example.classification === "textbook") ?? examples[0] ?? null;
}

/* ─────────────────────────────────────────────────────────── setup screenshots ───── */

/*
 * A setup's screenshot reaches storage through the same three steps as a trade's: reserve
 * a slot (the server writes a pending record and signs a one-shot upload URL), send the
 * bytes straight to Cloud Storage, then finalize (the server reads the bytes back,
 * validates them and marks the record ready). Only a ready record is ever shown.
 *
 * The sequence lives here, apart from any component, so the create form and the edit
 * gallery follow exactly the same order and the order itself can be tested.
 */

/** The browser's early check. The server checks the bytes themselves again on finalize. */
export function checkScreenshotFile(file: Pick<File, "type" | "size">): { ok: true } | { ok: false; message: string } {
  if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, message: "Screenshots must be PNG, JPEG or WEBP." };
  }
  if (file.size > MAX_SCREENSHOT_BYTES) {
    return { ok: false, message: `That image is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_SCREENSHOT_BYTES)}.` };
  }
  return { ok: true };
}

export interface ScreenshotUploadSteps<F> {
  reserve: (
    setupId: string,
    input: { declaredType: string; byteSize: number; filename: string | null; classification: string; caption: string },
  ) => Promise<
    | { ok: true; screenshotId: string; uploadUrl: string; headers: Record<string, string> }
    | { ok: false; message: string }
  >;
  put: (url: string, headers: Record<string, string>, file: F, onProgress: (fraction: number) => void) => Promise<void>;
  finalize: (setupId: string, screenshotId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  abandon: (setupId: string, screenshotId: string) => Promise<void>;
}

export type ScreenshotUploadResult =
  | { ok: true; screenshotId: string }
  | { ok: false; stage: "reserve" | "upload" | "confirm"; message: string; screenshotId: string | null };

/**
 * Reserve, send, finalize: resolves only once the screenshot is stored and confirmed.
 *
 * A send that fails releases its reservation, so a retry starts clean and the setup never
 * holds a pending slot for bytes that will not arrive.
 */
export async function uploadSetupScreenshot<F extends Pick<File, "type" | "size" | "name">>(
  setupId: string,
  file: F,
  steps: ScreenshotUploadSteps<F>,
  onProgress: (fraction: number) => void = () => {},
): Promise<ScreenshotUploadResult> {
  const reserved = await steps
    .reserve(setupId, {
      declaredType: file.type,
      byteSize: file.size,
      filename: file.name || null,
      classification: "textbook",
      caption: "",
    })
    .catch(() => null);
  if (!reserved) {
    return { ok: false, stage: "reserve", screenshotId: null, message: "The screenshot upload could not start. Try again." };
  }
  if (!reserved.ok) return { ok: false, stage: "reserve", screenshotId: null, message: reserved.message };

  try {
    await steps.put(reserved.uploadUrl, reserved.headers, file, onProgress);
  } catch {
    await steps.abandon(setupId, reserved.screenshotId).catch(() => {});
    return {
      ok: false,
      stage: "upload",
      screenshotId: reserved.screenshotId,
      message: "The screenshot could not be sent to storage, so it was not saved. Try again.",
    };
  }

  const finalized = await steps.finalize(setupId, reserved.screenshotId).catch(() => null);
  if (!finalized) {
    return {
      ok: false,
      stage: "confirm",
      screenshotId: reserved.screenshotId,
      message: "The screenshot was sent, but confirming it was interrupted. Refresh before uploading it again.",
    };
  }
  if (!finalized.ok) return { ok: false, stage: "confirm", screenshotId: reserved.screenshotId, message: finalized.message };
  return { ok: true, screenshotId: reserved.screenshotId };
}

/**
 * What submitting the create form does. Once the setup exists, never create it again: a
 * failed screenshot is retried against the setup already saved.
 */
export function createFormIntent(savedSetupId: string | null): "create" | "retry-screenshot" {
  return savedSetupId === null ? "create" : "retry-screenshot";
}

/**
 * After a new setup is saved: upload its screenshot, if one was chosen, and open the setup
 * only once that upload is stored. A failure leaves the saved setup alone and does not open
 * it, so the form can say what went wrong and offer the retry.
 */
export async function finishNewSetup<F extends Pick<File, "type" | "size" | "name">>(
  setupId: string,
  file: F | null,
  steps: ScreenshotUploadSteps<F>,
  on: { uploading: () => void; progress?: (fraction: number) => void; open: (setupId: string) => void },
): Promise<ScreenshotUploadResult | { ok: true; screenshotId: null }> {
  if (!file) {
    on.open(setupId);
    return { ok: true, screenshotId: null };
  }
  on.uploading();
  const result = await uploadSetupScreenshot(setupId, file, steps, on.progress);
  if (result.ok) on.open(setupId);
  return result;
}

/* ─────────────────────────────────────────────── stable preview links ───── */

/**
 * How long a setup preview's signed link stays the same.
 *
 * A signed URL carries the moment it was signed, so signing on every render gave each visit
 * a new URL and the browser re-downloaded every cover even though the preview objects are
 * stored `private, max-age=31536000, immutable`. Fixing the signing moment to the start of a
 * thirty-minute window makes every render inside that window produce the same URL, so a
 * return visit shows the covers from the browser's cache.
 */
export const PREVIEW_LINK_WINDOW_MS = 30 * 60 * 1000;

/**
 * The window a preview link is signed for at `now`: valid from the window's start until two
 * windows later, so a link handed out at any moment stays valid for between thirty and sixty
 * minutes. Previews only; an original is always signed fresh and short-lived.
 */
export function previewLinkWindow(now: number): { accessibleAt: number; expires: number } {
  const accessibleAt = Math.floor(now / PREVIEW_LINK_WINDOW_MS) * PREVIEW_LINK_WINDOW_MS;
  return { accessibleAt, expires: accessibleAt + 2 * PREVIEW_LINK_WINDOW_MS };
}
