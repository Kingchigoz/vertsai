/**
 * Who a trader can have beside them, and what they tell their coach.
 *
 * ─── Why this is a module and not two hardcoded cards ─────────────────────────────
 *
 * The choice has to survive being read back. It arrives from a form and from a stored
 * preference, and both of those are untrusted until something checks them, so the
 * catalogue, the options and their parsers live together, and every screen that needs any
 * of them takes it from here rather than re-listing them itself. Nothing here touches the
 * server, so the setup screens can build the brief in the browser with the same code the
 * server uses to check it.
 *
 * ─── Identity and presentation ────────────────────────────────────────────────────
 *
 * A coach's id is who they are; everything else is how they are shown. Only the id is ever
 * stored. Theo and Nora's names, lines and artwork live in this catalogue, so renaming a
 * coach, re-lettering a card or rewriting a line is an edit here and never a migration.
 *
 * ─── What the coaches say ─────────────────────────────────────────────────────────
 *
 * Every line a coach "says" in setup is written here, in advance, and chosen by the trader's
 * own selections. None of it is generated and none of it describes the trader's trading:
 * there is nothing yet that could read it, and a line that sounded as though there were
 * would be a lie about the product.
 */

/* ─────────────────────────────────────────────────────────────── coaches ───── */

/** Stable identities. Never renamed: stored on every trader's preference. */
export const COACH_IDS = ["male", "female"] as const;
export type CoachId = (typeof COACH_IDS)[number];

export interface CoachLines {
  /** Opening the first setup stage. */
  you: string;
  focus: string;
  rhythm: string;
  /** Under the brief, addressed to the trader by the name they gave. */
  signOff: (name: string) => string;
  /** One short acknowledgement per focus area, in this coach's voice. */
  onFocus: Record<FocusId, string>;
}

export interface Coach {
  id: CoachId;
  /** Presentation only. The id is the identity. */
  displayName: string;
  /** The three words under the name, as lettered into the artwork. */
  tagline: string;
  /**
   * The selection card: the finished artwork, with the name and tagline lettered into its
   * lower band. One image in both themes; the theme dresses the room around a coach, never
   * the coach.
   */
  art: string;
  /** Everything the card says, for anyone who cannot see it. */
  alt: string;
  /**
   * The small round face used everywhere a coach is shown cropped (Coach, Settings, the site):
   * the newer picture of the coach (King, 2026-10-14), with where the face sits in it, as
   * fractions of its width and height, and how far to magnify it so the face fills the
   * frame. The picture shares the artwork's proportions and is never cropped or re-saved.
   */
  portrait: { src: string; x: number; y: number; zoom: number };
  lines: CoachLines;
}

/** The artwork's own proportions, shared by both cards. */
export const COACH_ART_SIZE = { width: 1145, height: 1374 } as const;

export const COACHES: readonly Coach[] = [
  {
    id: "male",
    displayName: "Theo",
    tagline: "Supportive. Strategic. Motivating.",
    art: "/brand/coach-theo.png",
    alt: "Theo. Supportive, strategic, motivating. Discipline creates freedom.",
    portrait: { src: "/brand/team-theo-logo.webp", x: 0.535, y: 0.2, zoom: 2.55 },
    lines: {
      you: "Let's start with the basics.",
      focus: "Pick what matters most. Three at most; focus is the point.",
      rhythm: "Tell me how you'd like to hear it.",
      signOff: (name) => `Stick to the plan, ${name}.`,
      onFocus: {
        discipline: "Discipline is the plan, kept. We'll keep it.",
        entries: "Good. Every entry should earn its place.",
        exits: "Good. Knowing when to leave is half the plan.",
        risk: "Good. Risk first, always.",
        psychology: "Good. We'll keep your plan and your head in the same place.",
        patience: "Good. Waiting is part of the plan too.",
        journaling: "Good. What gets written down gets better.",
        consistency: "Good. Same process, every day.",
      },
    },
  },
  {
    id: "female",
    displayName: "Nora",
    tagline: "Insightful. Encouraging. Focused.",
    art: "/brand/coach-nora.png",
    alt: "Nora. Insightful, encouraging, focused. Progress looks good on you.",
    portrait: { src: "/brand/team-nora-logo.webp", x: 0.5, y: 0.245, zoom: 2.3 },
    lines: {
      you: "First, a little about you.",
      focus: "Choose up to three. We'll start there.",
      rhythm: "How should I tell you what I notice?",
      signOff: (name) => `We'll notice what matters, ${name}.`,
      onFocus: {
        discipline: "We'll notice the moments it slips, and why.",
        entries: "We'll look closely at what makes a good entry for you.",
        exits: "We'll pay attention to how you leave a trade, not just how you enter.",
        risk: "We'll keep an eye on what you're really risking.",
        psychology: "We'll pay attention to how you feel, not just what you did.",
        patience: "We'll notice what pulls you in too early.",
        journaling: "Your notes will tell us a lot. Let's make them count.",
        consistency: "We'll look for what changes between good days and harder ones.",
      },
    },
  },
];

/**
 * A coach id, or nothing.
 *
 * Returns null rather than falling back to a default. Nobody should be given a coach they
 * did not choose because a value was mistyped.
 */
export function readCoachId(value: unknown): CoachId | null {
  return typeof value === "string" && (COACH_IDS as readonly string[]).includes(value)
    ? (value as CoachId)
    : null;
}

export function coachById(id: CoachId | null): Coach | null {
  return id === null ? null : (COACHES.find((coach) => coach.id === id) ?? null);
}

/* ─────────────────────────────────────────────────────────────── options ───── */

interface Option<Id extends string> {
  id: Id;
  label: string;
}

export const EXPERIENCES = [
  { id: "new", label: "Just starting", hint: "Learning the ropes", clause: "I'm just starting out." },
  { id: "few-years", label: "A few years", hint: "Building consistency", clause: "I've been trading for a few years." },
  { id: "long-time", label: "A long time", hint: "Refining what works", clause: "I've been trading for a long time." },
] as const satisfies readonly (Option<string> & { hint: string; clause: string })[];
export type ExperienceId = (typeof EXPERIENCES)[number]["id"];

/** What a good year looks like. An outcome, so it never repeats a focus area. */
export const GOALS = [
  { id: "learn", label: "Learn to trade properly", clause: "A good year means learning to trade properly." },
  { id: "profitable", label: "Become consistently profitable", clause: "A good year means becoming consistently profitable." },
  { id: "pass-evaluation", label: "Pass an evaluation", clause: "A good year means passing an evaluation." },
  { id: "funded", label: "Get funded and stay funded", clause: "A good year means getting funded and staying funded." },
  { id: "grow-account", label: "Grow my own account", clause: "A good year means growing my own account." },
] as const satisfies readonly (Option<string> & { clause: string })[];
export type GoalId = (typeof GOALS)[number]["id"];

/**
 * What the trader would like help with: broad intent, not a diagnosis.
 *
 * Specific behaviours, strengths and progress belong to Development, which works from the
 * trader's own evidence. This is only where they would like their coach to start.
 */
export const FOCUS_AREAS = [
  { id: "discipline", label: "Discipline", phrase: "discipline" },
  { id: "entries", label: "Entries", phrase: "entries" },
  { id: "exits", label: "Exits", phrase: "exits" },
  { id: "risk", label: "Risk management", phrase: "risk management" },
  { id: "psychology", label: "Psychology", phrase: "psychology" },
  { id: "patience", label: "Patience", phrase: "patience" },
  { id: "journaling", label: "Journaling", phrase: "journaling" },
  { id: "consistency", label: "Consistency", phrase: "consistency" },
] as const satisfies readonly (Option<string> & { phrase: string })[];
export type FocusId = (typeof FOCUS_AREAS)[number]["id"];
export const MAX_FOCUS = 3;

/**
 * How the trader likes to be coached. The example under each is how a coach in that style
 * might put something, written in advance and conditional on purpose: it describes the
 * style, never the trader.
 */
export const STYLES = [
  {
    id: "supportive",
    label: "Supportive",
    hint: "Calm and encouraging",
    clause: "Keep it calm and encouraging.",
    example: "A hard day doesn't undo good work. We'll look at it together.",
  },
  {
    id: "direct",
    label: "Direct",
    hint: "Plain and to the point",
    clause: "Be direct with me.",
    example: "If you move your stop, I'll ask you why.",
  },
  {
    id: "analytical",
    label: "Analytical",
    hint: "The reasoning behind it",
    clause: "Walk me through the reasoning.",
    example: "If your losses cluster late in the session, we'll look at what changes after midday.",
  },
  {
    id: "challenging",
    label: "Challenging",
    hint: "Holds you to account",
    clause: "Challenge me and hold me to account.",
    example: "You set the rules. I'll hold you to them, especially on the days you'd rather not.",
  },
] as const satisfies readonly (Option<string> & { hint: string; clause: string; example: string })[];
export type StyleId = (typeof STYLES)[number]["id"];

export const RHYTHMS = [
  { id: "after-trade", label: "After each trade", short: "After each trade", clause: "Check in after each trade." },
  { id: "end-of-day", label: "End of each trading day", short: "End of each day", clause: "Check in at the end of each trading day." },
  { id: "weekly", label: "Weekly", short: "Weekly", clause: "Check in once a week." },
  { id: "on-request", label: "Only when I ask", short: "When I ask", clause: "Check in only when I ask." },
] as const satisfies readonly (Option<string> & { short: string; clause: string })[];
export type RhythmId = (typeof RHYTHMS)[number]["id"];

export const NAME_MAX = 40;
export const NOTE_MAX = 500;

function oneOf<T extends readonly { id: string }[]>(options: T, value: unknown): T[number]["id"] | null {
  return typeof value === "string" && options.some((option) => option.id === value) ? (value as T[number]["id"]) : null;
}

export const readExperience = (value: unknown) => oneOf(EXPERIENCES, value);
export const readGoal = (value: unknown) => oneOf(GOALS, value);
export const readStyle = (value: unknown) => oneOf(STYLES, value);
export const readRhythm = (value: unknown) => oneOf(RHYTHMS, value);

/* Control characters and line breaks never belong in a name. */
const CONTROL = /[\u0000-\u001f\u007f]/u;

/** A name to be addressed by: trimmed, inner whitespace collapsed, 1 to NAME_MAX characters. */
export function readPreferredName(value: unknown): string | null {
  if (typeof value !== "string" || CONTROL.test(value)) return null;
  const name = value.trim().replace(/\s+/gu, " ");
  return name.length >= 1 && [...name].length <= NAME_MAX ? name : null;
}

/** Distinct known focus areas, in catalogue order, or null for anything else. */
export function readFocus(value: unknown): FocusId[] | null {
  if (!Array.isArray(value)) return null;
  const ids = new Set<FocusId>();
  for (const item of value) {
    const id = oneOf(FOCUS_AREAS, item);
    if (!id) return null;
    ids.add(id);
  }
  if (ids.size > MAX_FOCUS) return null;
  return FOCUS_AREAS.map((area) => area.id).filter((id) => ids.has(id));
}

/** The optional note: trimmed, line breaks kept, empty is no note, longer than NOTE_MAX is refused. */
export function readNote(value: unknown): { ok: true; note: string | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, note: null };
  if (typeof value !== "string") return { ok: false };
  const note = value.replace(/\r\n?/gu, "\n").trim();
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(note)) return { ok: false };
  if ([...note].length > NOTE_MAX) return { ok: false };
  return { ok: true, note: note.length > 0 ? note : null };
}

/* ─────────────────────────────────────────────────────────────── profile ───── */

/**
 * What a trader has told their coach. Every field may be missing while setup is in
 * progress; `completedAt` is set once, when they confirm their brief.
 */
export interface CoachProfile {
  coachId: CoachId | null;
  preferredName: string | null;
  experience: ExperienceId | null;
  goal: GoalId | null;
  focus: FocusId[];
  style: StyleId | null;
  rhythm: RhythmId | null;
  note: string | null;
  completedAt: string | null;
  updatedAt: string | null;
}

export const COACH_PROFILE_VERSION = 1;

export const EMPTY_PROFILE: CoachProfile = {
  coachId: null,
  preferredName: null,
  experience: null,
  goal: null,
  focus: [],
  style: null,
  rhythm: null,
  note: null,
  completedAt: null,
  updatedAt: null,
};

const readIso = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

/**
 * A stored profile, read back field by field. Anything unrecognised, from an older version
 * or from nothing at all, reads as unanswered rather than failing the page.
 */
export function readCoachProfile(raw: unknown): CoachProfile {
  if (!raw || typeof raw !== "object") return { ...EMPTY_PROFILE };
  const data = raw as Record<string, unknown>;
  const note = readNote(data.note);
  return {
    coachId: readCoachId(data.coachId),
    preferredName: readPreferredName(data.preferredName),
    experience: readExperience(data.experience),
    goal: readGoal(data.goal),
    focus: readFocus(data.focus) ?? [],
    style: readStyle(data.style),
    rhythm: readRhythm(data.rhythm),
    note: note.ok ? note.note : null,
    completedAt: readIso(data.completedAt),
    updatedAt: readIso(data.updatedAt),
  };
}

/* ──────────────────────────────────────────────────────────────── stages ───── */

export const SETUP_STAGES = [
  { id: "you", label: "You" },
  { id: "focus", label: "Focus" },
  { id: "rhythm", label: "Rhythm" },
] as const;
export type SetupStage = (typeof SETUP_STAGES)[number]["id"];

export function readStage(value: unknown): SetupStage | null {
  return oneOf(SETUP_STAGES, value);
}

export function stageComplete(profile: CoachProfile, stage: SetupStage): boolean {
  switch (stage) {
    case "you":
      return profile.preferredName !== null && profile.experience !== null && profile.goal !== null;
    case "focus":
      return profile.focus.length >= 1;
    case "rhythm":
      return profile.style !== null && profile.rhythm !== null;
  }
}

/** The first stage still to answer, or null once every stage is answered. */
export function firstIncompleteStage(profile: CoachProfile): SetupStage | null {
  return SETUP_STAGES.find((stage) => !stageComplete(profile, stage.id))?.id ?? null;
}

/** Ready to be confirmed: a coach and every stage answered. */
export function profileAnswered(profile: CoachProfile): boolean {
  return profile.coachId !== null && firstIncompleteStage(profile) === null;
}

export function profileComplete(profile: CoachProfile): boolean {
  return profileAnswered(profile) && profile.completedAt !== null;
}

/**
 * The stage a trader may open. Ahead of where they have reached is not reachable: a link to
 * Rhythm before You is answered lands on You. Behind it, and every stage once they are done,
 * is fine.
 */
export function reachableStage(profile: CoachProfile, requested: SetupStage | null): SetupStage {
  const next = firstIncompleteStage(profile);
  if (requested === null) return next ?? "you";
  if (next === null) return requested;
  const order = SETUP_STAGES.map((stage) => stage.id);
  return order.indexOf(requested) <= order.indexOf(next) ? requested : next;
}

/* ─────────────────────────────────────────────────────────── stage input ───── */

export type StageErrors = Partial<Record<"preferredName" | "experience" | "goal" | "focus" | "style" | "rhythm" | "note", string>>;

export type StageResult =
  | { ok: true; values: Partial<CoachProfile> }
  | { ok: false; errors: StageErrors };

/** One stage's answers, checked. The same rules the browser applies before it lets anyone continue. */
export function validateStage(stage: SetupStage, input: Record<string, unknown>): StageResult {
  const errors: StageErrors = {};
  if (stage === "you") {
    const preferredName = readPreferredName(input.preferredName);
    const experience = readExperience(input.experience);
    const goal = readGoal(input.goal);
    if (!preferredName) errors.preferredName = `Tell your coach what to call you, in ${NAME_MAX} characters or fewer.`;
    if (!experience) errors.experience = "Choose how long you've been trading.";
    if (!goal) errors.goal = "Choose what would make this a good year.";
    return preferredName && experience && goal ? { ok: true, values: { preferredName, experience, goal } } : { ok: false, errors };
  }
  if (stage === "focus") {
    const focus = readFocus(input.focus);
    if (!focus || focus.length === 0) {
      errors.focus = `Choose between one and ${MAX_FOCUS} areas.`;
      return { ok: false, errors };
    }
    return { ok: true, values: { focus } };
  }
  const style = readStyle(input.style);
  const rhythm = readRhythm(input.rhythm);
  const note = readNote(input.note);
  if (!style) errors.style = "Choose how you'd like to be coached.";
  if (!rhythm) errors.rhythm = "Choose when you'd like to hear from your coach.";
  if (!note.ok) errors.note = `Keep your note to ${NOTE_MAX} characters.`;
  return style && rhythm && note.ok ? { ok: true, values: { style, rhythm, note: note.note } } : { ok: false, errors };
}

/* ───────────────────────────────────────────────────────────────── brief ───── */

export type BriefKey = "coach" | "name" | "experience" | "goal" | "focus" | "style" | "rhythm" | "note";

export interface BriefClause {
  key: BriefKey;
  /** Where to change it. The coach is changed on the choose screen. */
  stage: SetupStage | "coach";
  /** The sentence, or null while it is unanswered. */
  text: string | null;
  /** What the sentence will be about, shown faintly until it is answered. */
  pending: string;
}

/** "a", "a and b", "a, b and c". */
export function listPhrase(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

const find = <T extends { id: string }>(options: readonly T[], id: string | null) =>
  id === null ? undefined : options.find((option) => option.id === id);

/**
 * The brief, sentence by sentence, built only from the trader's own answers. The note is
 * last and appears only when there is one.
 */
export function briefClauses(profile: CoachProfile): BriefClause[] {
  const coach = coachById(profile.coachId);
  const focus = profile.focus.map((id) => find(FOCUS_AREAS, id)!.phrase);
  const clauses: BriefClause[] = [
    { key: "coach", stage: "coach", text: coach ? `${coach.displayName} is your coach.` : null, pending: "Your coach" },
    { key: "name", stage: "you", text: profile.preferredName ? `Call me ${profile.preferredName}.` : null, pending: "What to call you" },
    { key: "experience", stage: "you", text: find(EXPERIENCES, profile.experience)?.clause ?? null, pending: "Where you are as a trader" },
    { key: "goal", stage: "you", text: find(GOALS, profile.goal)?.clause ?? null, pending: "What a good year looks like" },
    { key: "focus", stage: "focus", text: focus.length ? `We'll work on ${listPhrase(focus)}.` : null, pending: "What you'd like help with" },
    { key: "style", stage: "rhythm", text: find(STYLES, profile.style)?.clause ?? null, pending: "How you like to be coached" },
    { key: "rhythm", stage: "rhythm", text: find(RHYTHMS, profile.rhythm)?.clause ?? null, pending: "When you'd like to hear from your coach" },
  ];
  if (profile.note) clauses.push({ key: "note", stage: "rhythm", text: profile.note, pending: "" });
  return clauses;
}

/** The one-line summary in the workspace header: the focus, then the rhythm. */
export function briefSummary(profile: CoachProfile): string {
  const phrase = listPhrase(profile.focus.map((id) => find(FOCUS_AREAS, id)!.phrase));
  const focus = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  const rhythm = find(RHYTHMS, profile.rhythm)?.short ?? "";
  return [focus, rhythm].filter(Boolean).join(" · ");
}
