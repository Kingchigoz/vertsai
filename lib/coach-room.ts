/**
 * Coaching, once a trader has set up their coach: conversations, what they are about, and
 * what the trader agrees to work on.
 *
 * ─── The unit of coaching is a conversation with a subject ────────────────────────
 *
 * A conversation is about something: a trade, a trading day, a week, one of the areas the
 * trader asked for help with, the session ahead, or nothing in particular. The subject is
 * fixed when the conversation starts, and so is what Vertsai knew about it at that moment
 * (the fact sheet, lib/coach-facts). History is simply the trader's conversations, newest
 * first, each titled by its subject.
 *
 * ─── Who says what ───────────────────────────────────────────────────────────────
 *
 * Vertsai computes, the coach interprets, the trader acts. A conversation keeps the three
 * apart in its own record: the fact sheet is Vertsai's, a coach message is the coach's
 * (either a question written here in advance, `origin: "written"`, or a reply from the
 * language model, `origin: "model"`), and a commitment is in the trader's own words.
 *
 * Nothing in this module touches the server, so the browser can check a message with the
 * same rules the server applies before it stores one.
 */

import { FOCUS_AREAS, coachById, readCoachId, type CoachId, type FocusId } from "./coach.ts";

/* ──────────────────────────────────────────────────────────────── kinds ───── */

export const CONVERSATION_KINDS = ["open", "trade", "day", "week", "focus", "prepare"] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

export const KIND_LABELS: Record<ConversationKind, string> = {
  open: "Conversation",
  trade: "Trade review",
  day: "Day review",
  week: "Weekly reflection",
  focus: "Working on",
  prepare: "Before trading",
};

export type Subject =
  | { kind: "open" }
  | { kind: "trade"; tradeId: string }
  | { kind: "day"; accountId: string; tradingDay: string }
  | { kind: "week"; accountId: string; weekStart: string }
  | { kind: "focus"; focus: FocusId }
  | { kind: "prepare" };

/* Firestore document ids the trader's own records use: no slashes, nothing exotic. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/u;

export function isSafeRecordId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID.test(value);
}

export function isCivilDate(value: unknown): value is string {
  if (typeof value !== "string" || !CIVIL_DATE.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

/** The Monday of the week a civil date falls in. Weeks start on Monday, as Calendar's do. */
export function weekStartOf(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7));
  return at.toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/**
 * A subject, read from an untrusted source (a form, or a stored document). Null for
 * anything that is not exactly one of the shapes above. Ids are checked for shape only:
 * whether the trade or account is the trader's own is decided by reading it beneath their
 * uid, never by trusting the id.
 */
export function readSubject(raw: unknown): Subject | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  switch (data.kind) {
    case "open":
      return { kind: "open" };
    case "prepare":
      return { kind: "prepare" };
    case "trade":
      return isSafeRecordId(data.tradeId) ? { kind: "trade", tradeId: data.tradeId } : null;
    case "day":
      return isSafeRecordId(data.accountId) && isCivilDate(data.tradingDay)
        ? { kind: "day", accountId: data.accountId, tradingDay: data.tradingDay }
        : null;
    case "week":
      return isSafeRecordId(data.accountId) && isCivilDate(data.weekStart) && weekStartOf(data.weekStart) === data.weekStart
        ? { kind: "week", accountId: data.accountId, weekStart: data.weekStart }
        : null;
    case "focus": {
      const focus = FOCUS_AREAS.find((area) => area.id === data.focus);
      return focus ? { kind: "focus", focus: focus.id } : null;
    }
    default:
      return null;
  }
}

/** A subject posted from a form: the kind and its fields as separate named values. */
export function subjectFromForm(form: { get(name: string): FormDataEntryValue | null }): Subject | null {
  const value = (name: string) => {
    const entry = form.get(name);
    return typeof entry === "string" ? entry : undefined;
  };
  return readSubject({
    kind: value("kind"),
    tradeId: value("tradeId"),
    accountId: value("accountId"),
    tradingDay: value("tradingDay"),
    weekStart: value("weekStart"),
    focus: value("focus"),
  });
}

/* ───────────────────────────────────────────────────────────── messages ───── */

export const MESSAGE_MAX = 2000;
/** A conversation is one document; this keeps it far inside Firestore's size limit. */
export const CONVERSATION_MAX_MESSAGES = 160;

export type MessageRole = "trader" | "coach";
export type MessageOrigin = "trader" | "written" | "model";

export interface CoachMessage {
  id: string;
  role: MessageRole;
  /** Who wrote the words: the trader, the coach's prepared question, or the language model. */
  origin: MessageOrigin;
  text: string;
  at: string;
}

/* Line breaks and tabs are kept; every other control character is refused. */
const MESSAGE_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/u;

/** What the trader typed: trimmed, line endings normalised, 1 to MESSAGE_MAX characters. */
export function readMessageText(value: unknown): { ok: true; text: string } | { ok: false; reason: string } {
  if (typeof value !== "string") return { ok: false, reason: "Write something first." };
  const text = value.replace(/\r\n?/gu, "\n").trim();
  if (text.length === 0) return { ok: false, reason: "Write something first." };
  if (MESSAGE_CONTROL.test(text)) return { ok: false, reason: "That message has characters it can't keep." };
  if ([...text].length > MESSAGE_MAX) return { ok: false, reason: `Keep a message to ${MESSAGE_MAX.toLocaleString("en-US")} characters.` };
  return { ok: true, text };
}

/** Whether the conversation is waiting on the coach: its last word is the trader's. */
export function awaitingReply(messages: readonly CoachMessage[]): boolean {
  return messages.length > 0 && messages[messages.length - 1].role === "trader";
}

/* ────────────────────────────────────────────────────────── fact sheets ───── */

/**
 * What Vertsai knew about the subject when the conversation started. Every value is a
 * finished string computed by Vertsai (lib/coach-facts), so the screen and the coach are
 * shown exactly the same thing and the model is never asked to work a number out.
 */
export interface FactRow {
  label: string;
  value: string;
  /** Only for money: gain is emerald, loss is red, as everywhere else in Vertsai. */
  tone?: "gain" | "loss" | null;
}

export interface FactSection {
  title: string;
  rows: FactRow[];
}

export interface FactSheet {
  /** One line naming what the sheet is about, e.g. "MNQ long, Thu 2 Oct". */
  headline: string;
  sections: FactSection[];
  /** Said plainly when Vertsai had less than the subject implies (a missing review, no trades). */
  gaps: string[];
}

export const EMPTY_SHEET: FactSheet = { headline: "", sections: [], gaps: [] };

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : null);

/** A stored sheet, read back defensively. Anything malformed is dropped rather than shown. */
export function readFactSheet(raw: unknown): FactSheet | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const headline = str(data.headline, 200);
  if (headline === null || !Array.isArray(data.sections)) return null;
  const sections: FactSection[] = [];
  for (const section of data.sections.slice(0, 12)) {
    if (!section || typeof section !== "object") continue;
    const s = section as Record<string, unknown>;
    const title = str(s.title, 120);
    if (title === null || !Array.isArray(s.rows)) continue;
    const rows: FactRow[] = [];
    for (const row of s.rows.slice(0, 40)) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const label = str(r.label, 120);
      const value = str(r.value, 1200);
      if (label === null || value === null) continue;
      rows.push({ label, value, tone: r.tone === "gain" || r.tone === "loss" ? r.tone : null });
    }
    sections.push({ title, rows });
  }
  const gaps = Array.isArray(data.gaps) ? data.gaps.flatMap((gap) => (typeof gap === "string" ? [gap.slice(0, 300)] : [])).slice(0, 8) : [];
  return { headline, sections, gaps };
}

/** The sheet as plain text: what the model is given, line for line what the screen shows. */
export function factSheetText(sheet: FactSheet): string {
  const lines = [sheet.headline];
  for (const section of sheet.sections) {
    lines.push("", `${section.title}:`);
    for (const row of section.rows) lines.push(`- ${row.label}: ${row.value}`);
  }
  if (sheet.gaps.length) {
    lines.push("", "Not available:");
    for (const gap of sheet.gaps) lines.push(`- ${gap}`);
  }
  return lines.join("\n").trim();
}

/* ──────────────────────────────────────────────────────── conversations ───── */

export interface Conversation {
  id: string;
  /** The coach the trader had when it started. Changing coach later does not rewrite history. */
  coachId: CoachId;
  subject: Subject;
  title: string;
  facts: FactSheet | null;
  /** When Vertsai computed the facts, which is when the conversation started. */
  factsAt: string | null;
  messages: CoachMessage[];
  createdAt: string;
  updatedAt: string;
}

/** What the history list needs, without the messages. */
export interface ConversationSummary {
  id: string;
  coachId: CoachId;
  kind: ConversationKind;
  title: string;
  /** The last thing said, shortened, for the list. */
  preview: string;
  messageCount: number;
  updatedAt: string;
}

const readIso = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

function readMessage(raw: unknown): CoachMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const role = data.role === "trader" || data.role === "coach" ? data.role : null;
  const origin = data.origin === "trader" || data.origin === "written" || data.origin === "model" ? data.origin : null;
  const at = readIso(data.at);
  if (!role || !origin || !at || typeof data.id !== "string" || typeof data.text !== "string") return null;
  if ((role === "trader") !== (origin === "trader")) return null;
  return { id: data.id.slice(0, 64), role, origin, text: data.text.slice(0, 8000), at };
}

/** A stored conversation, or null when it is not one this version can show honestly. */
export function readConversation(id: string, raw: unknown): Conversation | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const coachId = readCoachId(data.coachId);
  const subject = readSubject(data.subject);
  const createdAt = readIso(data.createdAt);
  const updatedAt = readIso(data.updatedAt);
  if (!coachId || !subject || !createdAt || !updatedAt) return null;
  const messages = Array.isArray(data.messages) ? data.messages.map(readMessage).filter((m): m is CoachMessage => m !== null) : [];
  return {
    id,
    coachId,
    subject,
    title: str(data.title, 120) ?? KIND_LABELS[subject.kind],
    facts: readFactSheet(data.facts),
    factsAt: readIso(data.factsAt),
    messages,
    createdAt,
    updatedAt,
  };
}

export function readConversationSummary(id: string, raw: unknown): ConversationSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const coachId = readCoachId(data.coachId);
  const subject = readSubject(data.subject);
  const updatedAt = readIso(data.updatedAt);
  if (!coachId || !subject || !updatedAt) return null;
  return {
    id,
    coachId,
    kind: subject.kind,
    title: str(data.title, 120) ?? KIND_LABELS[subject.kind],
    preview: str(data.preview, 200) ?? "",
    messageCount: typeof data.messageCount === "number" && Number.isFinite(data.messageCount) ? data.messageCount : 0,
    updatedAt,
  };
}

/** The list preview: the last message, on one line, at most PREVIEW_MAX characters. */
export const PREVIEW_MAX = 120;
export function previewOf(messages: readonly CoachMessage[]): string {
  const last = messages.at(-1);
  if (!last) return "";
  const flat = last.text.replace(/\s+/gu, " ").trim();
  return [...flat].length > PREVIEW_MAX ? `${[...flat].slice(0, PREVIEW_MAX - 1).join("").trimEnd()}…` : flat;
}

/** An open conversation's title: the trader's first words, shortened at a word boundary. */
export function titleFromText(text: string, max = 60): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  if ([...flat].length <= max) return flat;
  const cut = [...flat].slice(0, max).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/u, "")}…`;
}

/* ─────────────────────────────────────────────────────────── civil dates ───── */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Thu 2 Oct" for a trading day. A civil date, so no timezone can move it. */
export function shortDay(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  return `${WEEKDAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
}

/** "Thursday 2 Oct". */
export function longDay(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  return `${LONG_WEEKDAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
}

/** "29 Sep" for the start of a week. */
export function dayMonth(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
}

/* ──────────────────────────────────────────────────── what the coach asks ───── */

/**
 * The question each structured conversation opens with, in each coach's voice.
 *
 * Written here in advance, as setup's lines are, and stored with `origin: "written"`. They
 * are questions, not observations: none of them claims to have read the trader's trading,
 * because the facts are shown beside them by Vertsai and the coach has not said anything
 * about them yet. An open conversation has no opener: the trader speaks first.
 */
export function openingQuestion(coachId: CoachId, subject: Subject): string | null {
  const theo = coachId === "male";
  switch (subject.kind) {
    case "open":
      return null;
    case "trade":
      return theo
        ? "Let's take this one apart. Before the result: was this trade in your plan, and did you take it the way you meant to?"
        : "Let's look at this trade together. What were you seeing when you took it, and how did it feel once you were in?";
    case "day":
      return theo
        ? "Walk me through the day. What was the plan going in, and where did it hold or slip?"
        : "Tell me about the day. What did you notice in yourself as it went on?";
    case "week":
      return theo
        ? "Step back and look at the whole week. What's the one thing you'd repeat, and the one thing you wouldn't?"
        : "Looking back over the whole week, what stands out to you first, and why that?";
    case "focus": {
      const phrase = FOCUS_AREAS.find((area) => area.id === subject.focus)!.phrase;
      return theo
        ? `You asked for help with ${phrase}. When did it last cost you, and what happened?`
        : `You wanted to work on ${phrase}. When did you last notice it, and what was happening around you?`;
    }
    case "prepare":
      return theo
        ? "Before you trade: what are you here to do today, and what would make you stop?"
        : "Before you start: how are you arriving today, and what do you want to protect?";
  }
}

/** What the composer invites, in the coach's name. */
export function composerPrompt(coachId: CoachId, subject: Subject): string {
  const name = coachById(coachId)!.displayName;
  return subject.kind === "open" ? `Ask ${name} about your trading…` : `Answer ${name}…`;
}

/**
 * The greeting at the top of the room. Two lines per coach: the first time, and every time
 * after. It names the trader and nothing else about them.
 */
export function greeting(coachId: CoachId, name: string, returning: boolean): string {
  if (coachId === "male") return returning ? `Good to see you, ${name}.` : `Let's get to work, ${name}.`;
  return returning ? `Welcome back, ${name}.` : `I'm here, ${name}. Where shall we start?`;
}

/* ─────────────────────────────────────────────────────────── commitments ───── */

/**
 * What the trader has agreed to work on with their coach, in their own words.
 *
 * Few on purpose: a coach holds you to one or two things, not a list. A commitment is
 * active until the trader marks it kept or lets it go; both leave the record, and the coach
 * is shown only the active ones.
 */
export const COMMITMENT_MAX = 160;
export const ACTIVE_COMMITMENTS_MAX = 3;

export type CommitmentStatus = "active" | "kept" | "released";

export interface Commitment {
  id: string;
  text: string;
  status: CommitmentStatus;
  /** The conversation it was agreed in, if any. */
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
}

export function readCommitmentText(value: unknown): { ok: true; text: string } | { ok: false; reason: string } {
  if (typeof value !== "string") return { ok: false, reason: "Write what you're committing to." };
  const text = value.replace(/\s+/gu, " ").trim();
  if (text.length === 0) return { ok: false, reason: "Write what you're committing to." };
  if (MESSAGE_CONTROL.test(text)) return { ok: false, reason: "That has characters it can't keep." };
  if ([...text].length > COMMITMENT_MAX) return { ok: false, reason: `Keep it to ${COMMITMENT_MAX} characters. Shorter is easier to keep.` };
  return { ok: true, text };
}

export function readCommitment(id: string, raw: unknown): Commitment | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const text = readCommitmentText(data.text);
  const status = data.status === "active" || data.status === "kept" || data.status === "released" ? data.status : null;
  const createdAt = readIso(data.createdAt);
  const updatedAt = readIso(data.updatedAt);
  if (!text.ok || !status || !createdAt || !updatedAt) return null;
  return {
    id,
    text: text.text,
    status,
    conversationId: isSafeRecordId(data.conversationId) ? data.conversationId : null,
    createdAt,
    updatedAt,
  };
}
