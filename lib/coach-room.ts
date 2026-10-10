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

export const CONVERSATION_KINDS = ["open", "trade", "day", "week", "focus", "prepare", "insight", "development"] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

export const KIND_LABELS: Record<ConversationKind, string> = {
  open: "Conversation",
  trade: "Trade review",
  day: "Day review",
  week: "Weekly reflection",
  focus: "Working on",
  prepare: "Before trading",
  insight: "Insight",
  development: "Development focus",
};

export type Subject =
  | { kind: "open" }
  | { kind: "trade"; tradeId: string }
  | { kind: "day"; accountId: string; tradingDay: string }
  | { kind: "week"; accountId: string; weekStart: string }
  | { kind: "focus"; focus: FocusId }
  | { kind: "prepare" }
  /**
   * Handed over from another Vertsai surface (lib/firestore/coach-handoff): a reference, never
   * content. `scope` and `ref` name a record that surface keeps for the trader; Coach resolves
   * them beneath the trader's uid and builds its own fact sheet from what comes back.
   */
  | { kind: "insight"; scope: string; ref: string }
  /**
   * Handed over from Development (lib/development/coach-handoff): the trader's focus by id, and the
   * revision of its evidence when they asked (`stamp`, "e" and a number). Coach resolves the focus
   * beneath the trader's uid; the stamp only decides whether an earlier conversation about the same
   * focus still describes the same evidence, so new progress starts a new conversation.
   */
  | { kind: "development"; focusId: string; stamp: string };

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
    case "insight":
      return isSafeRecordId(data.scope) && isSafeRecordId(data.ref) ? { kind: "insight", scope: data.scope, ref: data.ref } : null;
    case "development":
      return isSafeRecordId(data.focusId) && typeof data.stamp === "string" && /^e\d{1,9}$/u.test(data.stamp) ? { kind: "development", focusId: data.focusId, stamp: data.stamp } : null;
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
    scope: value("scope"),
    ref: value("ref"),
    focusId: value("focusId"),
    stamp: value("stamp"),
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
/**
 * Where a fact comes from, which decides what the coach may do with it.
 *
 *   computed   a figure Vertsai calculated: a total, count, subtotal, the trade engine's own
 *              result for a trade. The only numbers the coach may present as Vertsai's figures.
 *   record     one recorded item as it stands (an instrument, a time, one trade in a list). The
 *              coach may quote it, never combine several into a new figure.
 *   trader     the trader's own words or answers (review, journal, brief): what they said,
 *              not a measurement.
 *
 * What the trader says in the conversation is a fourth source, carried as conversation turns
 * and never as a fact row. A row stored without a source reads as "record": the safe default,
 * since a record may be quoted but not added up.
 */
export const EVIDENCE_SOURCES = ["computed", "record", "trader"] as const;
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

export interface FactRow {
  label: string;
  value: string;
  /** Only for money: gain is emerald, loss is red, as everywhere else in Vertsai. */
  tone?: "gain" | "loss" | null;
  source?: EvidenceSource;
}

export const rowSource = (row: FactRow): EvidenceSource => row.source ?? "record";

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
  /**
   * How many stored items (sections, rows, gaps) were left out or shortened when the sheet was
   * read back, because they were malformed or beyond the limits below. Absent or 0: the sheet
   * is exactly what was stored. Anything above 0: it is partial, and must be presented as such.
   */
  omitted?: number;
  /**
   * Vertsai itself could not cover everything the sheet is about (a read stopped at its bound).
   * Set by the sheet's builder and said in its gaps; like `omitted`, it makes the sheet partial.
   */
  incomplete?: boolean;
}

export const EMPTY_SHEET: FactSheet = { headline: "", sections: [], gaps: [] };

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : null);

/** Sheet limits: what a stored sheet is read back to. */
export const SHEET_LIMITS = { sections: 12, rows: 40, title: 120, label: 120, value: 1200, headline: 200, gaps: 8, gap: 300 } as const;

/**
 * A stored sheet, read back defensively. Anything malformed or beyond SHEET_LIMITS is dropped
 * or shortened rather than shown, and every such loss is counted in `omitted`, so the sheet
 * never reads as complete when it is not. A sheet whose headline cannot be read is refused
 * outright: there is nothing to attach the count to.
 */
export function readFactSheet(raw: unknown): FactSheet | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (typeof data.headline !== "string" || !Array.isArray(data.sections)) return null;
  let omitted = typeof data.omitted === "number" && Number.isInteger(data.omitted) && data.omitted > 0 ? data.omitted : 0;
  const cut = (value: string, max: number) => {
    if (value.length > max) omitted += 1;
    return value.slice(0, max);
  };
  const countRows = (section: unknown) => (section && typeof section === "object" && Array.isArray((section as Record<string, unknown>).rows) ? ((section as Record<string, unknown>).rows as unknown[]).length : 0);

  const headline = cut(data.headline, SHEET_LIMITS.headline);
  const sections: FactSection[] = [];
  for (const section of data.sections.slice(SHEET_LIMITS.sections)) omitted += 1 + countRows(section);
  for (const section of data.sections.slice(0, SHEET_LIMITS.sections)) {
    const s = section && typeof section === "object" ? (section as Record<string, unknown>) : null;
    if (!s || typeof s.title !== "string" || !Array.isArray(s.rows)) {
      omitted += 1 + countRows(section);
      continue;
    }
    const title = cut(s.title, SHEET_LIMITS.title);
    omitted += Math.max(0, s.rows.length - SHEET_LIMITS.rows);
    const rows: FactRow[] = [];
    for (const row of s.rows.slice(0, SHEET_LIMITS.rows)) {
      const r = row && typeof row === "object" ? (row as Record<string, unknown>) : null;
      if (!r || typeof r.label !== "string" || typeof r.value !== "string") {
        omitted += 1;
        continue;
      }
      const source = (EVIDENCE_SOURCES as readonly unknown[]).includes(r.source) ? (r.source as EvidenceSource) : undefined;
      rows.push({ label: cut(r.label, SHEET_LIMITS.label), value: cut(r.value, SHEET_LIMITS.value), tone: r.tone === "gain" || r.tone === "loss" ? r.tone : null, ...(source ? { source } : {}) });
    }
    sections.push({ title, rows });
  }
  const gaps: string[] = [];
  if (Array.isArray(data.gaps)) {
    for (const gap of data.gaps) {
      if (typeof gap !== "string" || gaps.length >= SHEET_LIMITS.gaps) omitted += 1;
      else gaps.push(cut(gap, SHEET_LIMITS.gap));
    }
  }
  const incomplete = data.incomplete === true ? { incomplete: true } : {};
  return omitted > 0 ? { headline, sections, gaps, omitted, ...incomplete } : { headline, sections, gaps, ...incomplete };
}

/** Whether a sheet is exactly what Vertsai computed, or lost something on the way back. */
export function sheetComplete(sheet: FactSheet): boolean {
  return !sheet.omitted && !sheet.incomplete;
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

/* ─────────────────────────────────────────────────────── account scope ───── */

/**
 * Which of the trader's accounts a conversation is about, decided by Vertsai when it starts.
 *
 *   account       one account, known from the records: the trade's own account, the account a
 *                 day or week review is for, or the trader's only account. The coach never asks
 *                 which account; it is this one.
 *   trader-wide   no one account: an open conversation, a focus area or the session ahead, for a
 *                 trader with several accounts. The coach is given their accounts' display names
 *                 and nothing else about them, so a question that depends on the account is
 *                 answered by asking which, not by guessing or blending them.
 *
 * Data minimisation: an account here is its id and display name only. What its capital is
 * reaches the coach through the evidence, where the coaching needs it, never for choosing an
 * account. The scope is the coach's, not a section of the trader's screen.
 *
 * Computed on the server from accounts read beneath the trader's uid, never from a form, and
 * stored with the conversation like its fact sheet: renaming or adding an account later does
 * not change what an existing conversation is about. A conversation stored before scopes
 * existed has none, and is coached exactly as it was.
 */
export interface ScopeAccount {
  id: string;
  name: string;
}

export type AccountScopeBasis = "trade" | "day" | "week" | "insight" | "development" | "only";

export type AccountScope =
  | { kind: "account"; basis: AccountScopeBasis; account: ScopeAccount }
  | { kind: "trader-wide"; accounts: ScopeAccount[]; total: number };

/** The most accounts a trader-wide scope lists by name; the rest are counted. */
export const SCOPE_ACCOUNTS_MAX = 12;
export const SCOPE_NAME_MAX = 80;

const SCOPE_BASES: readonly AccountScopeBasis[] = ["trade", "day", "week", "insight", "development", "only"];

function readScopeAccount(raw: unknown): ScopeAccount | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (!isSafeRecordId(data.id) || typeof data.name !== "string") return null;
  const name = data.name.replace(/\s+/gu, " ").trim().slice(0, SCOPE_NAME_MAX);
  if (!name) return null;
  return { id: data.id, name };
}

/**
 * A stored scope, read back strictly: anything malformed reads as no scope at all, so a damaged
 * scope can never point the coach at the wrong account. It only loses the account guidance.
 */
export function readAccountScope(raw: unknown): AccountScope | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (data.kind === "account") {
    const account = readScopeAccount(data.account);
    const basis = (SCOPE_BASES as readonly unknown[]).includes(data.basis) ? (data.basis as AccountScopeBasis) : null;
    return account && basis ? { kind: "account", basis, account } : null;
  }
  if (data.kind === "trader-wide") {
    if (!Array.isArray(data.accounts) || data.accounts.length > SCOPE_ACCOUNTS_MAX) return null;
    const accounts = data.accounts.map(readScopeAccount);
    if (accounts.some((account) => account === null)) return null;
    const total = data.total;
    if (typeof total !== "number" || !Number.isInteger(total) || total < accounts.length) return null;
    return { kind: "trader-wide", accounts: accounts as ScopeAccount[], total };
  }
  return null;
}

/* ──────────────────────────────────────────────────────── reply attempts ───── */

/**
 * The reservation that lets one coach reply be generated at most once.
 *
 * A reply is owed to one trader message, so that message's id is the reply's identity. Before
 * any model call, the server writes an attempt naming it, in a transaction that refuses if a
 * live attempt for the same message already exists. Only the request holding the attempt calls
 * the model, after the transaction has committed, and the reply is stored under the attempt's
 * own id, so storing it twice is a no-op.
 *
 *   dispatching   reserved and (about to be) sent. Blocks every other attempt until it settles
 *                 or goes stale, and blocks the trader adding a message meanwhile.
 *   failed        settled: the provider refused or returned nothing usable. Nothing to keep.
 *   unresolved    settled: no answer came back, so a reply may have been generated and lost.
 *                 Never re-sent automatically; the trader asking again starts a new attempt.
 *
 * A dispatching attempt older than REPLY_STALE_MS (the process died, say) reads as
 * unresolved, with the same rule.
 */
export type ReplyAttemptStatus = "dispatching" | "failed" | "unresolved";

export interface ReplyAttempt {
  id: string;
  /** The trader message this reply answers. */
  forMessageId: string;
  status: ReplyAttemptStatus;
  /** A failure category from lib/coach-errors, once settled. */
  reason: string | null;
  at: string;
}

export function readReplyAttempt(raw: unknown): ReplyAttempt | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const status = data.status === "dispatching" || data.status === "failed" || data.status === "unresolved" ? data.status : null;
  const at = readIso(data.at);
  if (!status || !at || typeof data.id !== "string" || typeof data.forMessageId !== "string") return null;
  return { id: data.id.slice(0, 64), forMessageId: data.forMessageId.slice(0, 64), status, reason: typeof data.reason === "string" ? data.reason.slice(0, 40) : null, at };
}

/** An attempt still in flight: dispatching and not yet stale. */
export function replyInFlight(attempt: ReplyAttempt | null, now: number, staleMs: number): boolean {
  return attempt !== null && attempt.status === "dispatching" && now - Date.parse(attempt.at) < staleMs;
}

/* ──────────────────────────────────────────────────────── conversations ───── */

export interface Conversation {
  id: string;
  /** The coach the trader had when it started. Changing coach later does not rewrite history. */
  coachId: CoachId;
  subject: Subject;
  title: string;
  facts: FactSheet | null;
  /** Which account it is about, fixed when it started. Null for conversations from before scopes. */
  accountScope: AccountScope | null;
  /**
   * Vertsai Finance for one account (lib/coach-finance), read the first time the trader's words
   * made Finance relevant and Vertsai could tell which account (lib/coach-finance-intent), then
   * kept for the rest of the conversation. The coach's; not shown beside the conversation. Null
   * until then, and always null without `financeAccountId`: a sheet stored without the account
   * it belongs to is never given to the coach.
   */
  finance: FactSheet | null;
  /** The one account `finance` is for. */
  financeAccountId: string | null;
  /** When it was read, which can be long after the conversation started. */
  financeAt: string | null;
  /**
   * The trader message for which Finance was relevant but Vertsai couldn't tell which account:
   * the coach asks which, and the trader's answer resolves it. Null otherwise.
   */
  financeAsk: string | null;
  /**
   * Trading history Vertsai retrieved because the trader asked for it (lib/firestore/coach-memory):
   * at most MEMORY_KEPT entries, most recently used first, each for one account. The coach is given
   * only the first. Kept so the same question never reads the same records twice. Never shown
   * beside the conversation, and never changes its facts.
   */
  memory: MemoryEntry[];
  /**
   * History was asked for but Vertsai couldn't tell which account: `request` is the trader message
   * that asked, `on` the message the coach was told to ask "which account?" for. The trader's answer
   * resolves it. Null otherwise.
   */
  memoryAsk: MemoryAsk | null;
  /** When Vertsai computed the facts, which is when the conversation started. */
  factsAt: string | null;
  messages: CoachMessage[];
  /** The latest reply attempt, if one is unsettled or failed; cleared when a reply is stored. */
  replyAttempt: ReplyAttempt | null;
  /** When the trader pinned it, or null. Only the history's presentation reads it; never the coach. */
  pinnedAt: string | null;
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
  /** When the trader pinned it, or null: pinned conversations head the history. */
  pinnedAt: string | null;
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
    accountScope: readAccountScope(data.accountScope),
    ...readFinance(data),
    ...readMemory(data),
    factsAt: readIso(data.factsAt),
    messages,
    replyAttempt: readReplyAttempt(data.replyAttempt),
    pinnedAt: readPin(data, updatedAt),
    createdAt,
    updatedAt,
  };
}

/** Finance only with the account it belongs to; a pending "which account?" only with its message. */
function readFinance(data: Record<string, unknown>): Pick<Conversation, "finance" | "financeAccountId" | "financeAt" | "financeAsk"> {
  const financeAccountId = isSafeRecordId(data.financeAccountId) ? data.financeAccountId : null;
  return {
    finance: financeAccountId ? readFactSheet(data.finance) : null,
    financeAccountId,
    financeAt: financeAccountId ? readIso(data.financeAt) : null,
    financeAsk: typeof data.financeAsk === "string" && data.financeAsk.length > 0 ? data.financeAsk.slice(0, 64) : null,
  };
}

/* ──────────────────────────────────────────────────────── trading memory ───── */

/** Retrieved trading history a conversation keeps for reuse; older ones are dropped. */
export const MEMORY_KEPT = 3;

export interface MemoryAsk {
  request: string;
  on: string;
  /** The account names the trader's words fitted, when several did: offered back in the question. */
  options: string[];
  /** They asked to compare accounts, so the question is which two. */
  two: boolean;
}

export interface MemoryEntry {
  /** What was asked, resolved (lib/coach-memory-intent requestKey): the same key is the same evidence. */
  key: string;
  /** The account it is about; for a two-account comparison, the first of `accountIds`. */
  accountId: string;
  /** Both accounts, in order, when it compares two; otherwise absent. */
  accountIds?: string[];
  /** When Vertsai read it. */
  at: string;
  /** Whether it can still change (it reaches today, or it is "the latest N trades"), so it is reused only briefly. */
  open: boolean;
  sheet: FactSheet;
}

/** Strict: an entry without its account, key or a readable sheet is dropped, never given to the coach. */
function readMemory(data: Record<string, unknown>): Pick<Conversation, "memory" | "memoryAsk"> {
  /* A few more than are kept are looked at, so one malformed entry doesn't cost a good one its place. */
  const entries = Array.isArray(data.memory) ? data.memory.slice(0, MEMORY_KEPT * 3) : [];
  const memory = entries.flatMap((raw): MemoryEntry[] => {
    if (!raw || typeof raw !== "object") return [];
    const entry = raw as Record<string, unknown>;
    const sheet = readFactSheet(entry.sheet);
    const at = readIso(entry.at);
    if (!isSafeRecordId(entry.accountId) || typeof entry.key !== "string" || !entry.key || !at || !sheet) return [];
    const pair = Array.isArray(entry.accountIds) && entry.accountIds.length === 2 && entry.accountIds.every(isSafeRecordId) && entry.accountIds[0] === entry.accountId ? { accountIds: entry.accountIds as string[] } : {};
    return [{ key: entry.key.slice(0, 300), accountId: entry.accountId, at, open: entry.open !== false, sheet, ...pair }];
  }).slice(0, MEMORY_KEPT);
  const ask = data.memoryAsk && typeof data.memoryAsk === "object" ? (data.memoryAsk as Record<string, unknown>) : null;
  const options = ask && Array.isArray(ask.options) ? ask.options.filter((o): o is string => typeof o === "string" && o.length > 0).slice(0, 4).map((o) => o.slice(0, SCOPE_NAME_MAX)) : [];
  const memoryAsk = ask && typeof ask.request === "string" && ask.request && typeof ask.on === "string" && ask.on ? { request: ask.request.slice(0, 64), on: ask.on.slice(0, 64), options, two: ask.two === true } : null;
  return { memory, memoryAsk };
}

/**
 * Pinned is `pinned: true` on the conversation; `pinnedAt` only orders the pins among
 * themselves. A pin with no readable time still counts, ordered by the conversation's activity.
 */
function readPin(data: Record<string, unknown>, updatedAt: string): string | null {
  return data.pinned === true ? (readIso(data.pinnedAt) ?? updatedAt) : null;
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
    pinnedAt: readPin(data, updatedAt),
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
    case "insight":
      return theo
        ? "I have this Insight open beside us. Where do you want to start: why it might be happening, the trades behind it, or whether it has happened before?"
        : "I have this Insight open with us. What would you like to understand about it: why it might be happening, the trades behind it, or whether it has happened before?";
    case "development":
      return theo
        ? "I have your development focus open beside us, with Vertsai's count of how it has gone. Where do you want to start: the situations you missed, what has changed since you began, or what to do next time?"
        : "I have your development focus open with us, and how it has gone so far. What would you like to look at: the moments it slipped, what has changed since you started, or what would help next time?";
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

/**
 * Conversations the trader can pin to the head of their history at once. A fourth is refused,
 * never swapped in for one of the three: the trader unpins one first.
 */
export const PINNED_MAX = 3;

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
