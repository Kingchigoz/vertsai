import "server-only";

import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import { REPLY_STALE_MS } from "@/lib/coach-model";
import {
  ACTIVE_COMMITMENTS_MAX,
  CONVERSATION_MAX_MESSAGES,
  PINNED_MAX,
  awaitingReply,
  isSafeRecordId,
  previewOf,
  readCommitment,
  readConversation,
  readConversationSummary,
  replyInFlight,
  type CoachMessage,
  type Commitment,
  type CommitmentStatus,
  type Conversation,
  type ConversationSummary,
  type FactSheet,
  type MemoryAsk,
  type MemoryEntry,
  type ReplyAttempt,
  type AccountScope,
  type Subject,
} from "@/lib/coach-room";
import type { CoachId } from "@/lib/coach";

/**
 * Coaching conversations, commitments and the daily reply count, beneath the trader's uid.
 *
 *   users/{uid}/coachConversations/{id}   one document per conversation, messages inside it
 *   users/{uid}/coachCommitments/{id}     what the trader agreed to work on
 *   users/{uid}/coachUsage/mt-{yyyy-mm-dd}  how many coach replies the model wrote that day (America/Edmonton)
 *   users/{uid}/coachMeta/pins            touched by every pin, so two pins at once take turns
 *
 * A conversation is one document so that opening one is one read. It is bounded by
 * CONVERSATION_MAX_MESSAGES, which keeps it far inside Firestore's document size limit.
 * Every list is ordered by a single field, so nothing here needs a composite index.
 *
 * Written only by server code that took the uid from the verified session; the deny-all
 * rules in firestore.rules are unchanged.
 */
const VERSION = 1;

function user(uid: string) {
  if (!isSafeRecordId(uid)) throw new Error("Unsafe identifier.");
  return getAdminDb().collection("users").doc(uid);
}
const conversations = (uid: string) => user(uid).collection("coachConversations");
const commitments = (uid: string) => user(uid).collection("coachCommitments");
const usage = (uid: string) => user(uid).collection("coachUsage");
const pinTurn = (uid: string) => user(uid).collection("coachMeta").doc("pins");

export class ConversationFullError extends Error {}
export class ConversationChangedError extends Error {}
export class ReplyInProgressError extends Error {}
export class CommitmentLimitError extends Error {}

export function newMessage(role: CoachMessage["role"], origin: CoachMessage["origin"], text: string, at = new Date().toISOString(), id: string = randomUUID()): CoachMessage {
  return { id, role, origin, text, at };
}

/* ──────────────────────────────────────────────────────── conversations ───── */

export interface NewConversation {
  coachId: CoachId;
  subject: Subject;
  title: string;
  facts: FactSheet | null;
  /** Fixed with the facts, from the same records (lib/firestore/coach-context subjectFacts). */
  accountScope: AccountScope;
  messages: CoachMessage[];
}

export async function createConversation(uid: string, input: NewConversation): Promise<string> {
  const ref = conversations(uid).doc();
  const now = new Date().toISOString();
  await ref.set({
    version: VERSION,
    coachId: input.coachId,
    subject: input.subject,
    title: input.title,
    facts: input.facts,
    accountScope: input.accountScope,
    /* No Finance at the start: read only once the trader's words make it relevant (lib/firestore/coach-finance). */
    finance: null,
    financeAccountId: null,
    financeAt: null,
    financeAsk: null,
    /* No trading history either: read only when the trader asks for it (lib/firestore/coach-memory). */
    memory: [],
    memoryAsk: null,
    factsAt: input.facts ? now : null,
    messages: input.messages,
    messageCount: input.messages.length,
    preview: previewOf(input.messages),
    replyAttempt: null,
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}

/**
 * The conversation already had about this trade, day or week, if there is one: coming back to
 * a subject reopens it rather than starting a second. Equality filters only, so Firestore
 * answers it from its single-field indexes; nothing composite is needed.
 */
/**
 * Records Vertsai Finance for one account on the conversation, or that the coach should ask which
 * account. Only these fields are written, so it can never overwrite a message or a reply attempt.
 */
export type FinanceUpdate =
  | { finance: FactSheet; financeAccountId: string; financeAt: string; financeAsk: null }
  | { financeAsk: string | null };

export async function setConversationFinance(uid: string, id: string, update: FinanceUpdate): Promise<void> {
  if (!isSafeRecordId(id)) throw new Error("Unsafe identifier.");
  await conversations(uid).doc(id).update(update);
}

/**
 * Records retrieved trading history on the conversation (most recently used first, at most
 * MEMORY_KEPT), or that the coach should ask which account. Only these fields are written, so it can
 * never overwrite a message, a reply attempt or the conversation's own facts.
 */
export type MemoryUpdate = { memory: MemoryEntry[]; memoryAsk: null } | { memoryAsk: MemoryAsk | null };

export async function setConversationMemory(uid: string, id: string, update: MemoryUpdate): Promise<void> {
  if (!isSafeRecordId(id)) throw new Error("Unsafe identifier.");
  await conversations(uid).doc(id).update(update);
}

export async function findConversation(uid: string, subject: Subject): Promise<string | null> {
  let query: FirebaseFirestore.Query = conversations(uid).where("subject.kind", "==", subject.kind);
  switch (subject.kind) {
    case "trade":
      query = query.where("subject.tradeId", "==", subject.tradeId);
      break;
    case "day":
      query = query.where("subject.accountId", "==", subject.accountId).where("subject.tradingDay", "==", subject.tradingDay);
      break;
    case "week":
      query = query.where("subject.accountId", "==", subject.accountId).where("subject.weekStart", "==", subject.weekStart);
      break;
    case "insight":
      query = query.where("subject.scope", "==", subject.scope).where("subject.ref", "==", subject.ref);
      break;
    case "development":
      query = query.where("subject.focusId", "==", subject.focusId).where("subject.stamp", "==", subject.stamp);
      break;
    default:
      return null;
  }
  const snapshot = await query.select("coachId").limit(1).get();
  return snapshot.docs[0]?.id ?? null;
}

export async function getConversation(uid: string, id: string): Promise<Conversation | null> {
  if (!isSafeRecordId(id)) return null;
  const snapshot = await conversations(uid).doc(id).get();
  if (!snapshot.exists) return null;
  const conversation = readConversation(snapshot.id, snapshot.data());
  if (!conversation) console.error(`[coach] unreadable conversation ${snapshot.id}`);
  return conversation;
}

/**
 * The history list, without the messages themselves: the pinned conversations first, in the
 * order they were pinned, then everything else by newest activity. The pins are read on their
 * own, so a pinned conversation older than the recent list still heads it. Two single-field
 * reads (an equality, and one ordering), so nothing needs a composite index.
 */
export const CONVERSATION_LIST_LIMIT = 40;
const SUMMARY_FIELDS = ["coachId", "subject", "title", "preview", "messageCount", "pinned", "pinnedAt", "updatedAt"] as const;
export async function listConversations(uid: string): Promise<ConversationSummary[]> {
  const [pinnedSnapshot, recentSnapshot] = await Promise.all([
    conversations(uid).where("pinned", "==", true).select(...SUMMARY_FIELDS).limit(PINNED_MAX).get(),
    conversations(uid).select(...SUMMARY_FIELDS).orderBy("updatedAt", "desc").limit(CONVERSATION_LIST_LIMIT).get(),
  ]);
  const read = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) =>
    docs.flatMap((doc) => {
      const summary = readConversationSummary(doc.id, doc.data());
      return summary ? [summary] : [];
    });
  const pinned = read(pinnedSnapshot.docs)
    .filter((c) => c.pinnedAt !== null)
    .sort((a, b) => a.pinnedAt!.localeCompare(b.pinnedAt!));
  const ids = new Set(pinned.map((c) => c.id));
  return [...pinned, ...read(recentSnapshot.docs).filter((c) => !ids.has(c.id))];
}

export type PinOutcome = "pinned" | "unpinned" | "limit" | "missing";

/**
 * Pins or unpins one of the trader's own conversations. Nothing else about it changes: not its
 * activity time, its messages or anything the coach is given, so unpinned it is back in its
 * place in the history. A fourth pin is refused ("limit"), never swapped for one of the three.
 * The pin lives on the conversation, so deleting the conversation takes the pin with it.
 *
 * The count and the write are one transaction, and every pin also writes the trader's pin
 * marker, so two pins made at the same moment (two tabs, two devices) are serialised: the
 * second sees the first, and is refused if it would make four.
 */
export async function setConversationPinned(uid: string, id: string, pinned: boolean): Promise<PinOutcome> {
  if (!isSafeRecordId(id)) return "missing";
  const ref = conversations(uid).doc(id);
  const turn = pinTurn(uid);
  return getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return "missing";
    const already = snapshot.get("pinned") === true;
    if (!pinned) {
      if (already) transaction.update(ref, { pinned: false, pinnedAt: null });
      return "unpinned";
    }
    if (already) return "pinned";
    await transaction.get(turn);
    const held = await transaction.get(conversations(uid).where("pinned", "==", true).select().limit(PINNED_MAX));
    if (held.docs.length >= PINNED_MAX) return "limit";
    const now = new Date().toISOString();
    transaction.set(turn, { changedAt: now });
    transaction.update(ref, { pinned: true, pinnedAt: now });
    return "pinned";
  });
}

/**
 * Adds messages to the end of a conversation.
 *
 * `expectedCount` is how many messages the caller's copy had. If another tab has added one
 * since, nothing is written and the caller reloads: two replies racing to the same question
 * would otherwise both be kept, out of order.
 */
export async function appendMessages(uid: string, id: string, expectedCount: number, messages: CoachMessage[]): Promise<Conversation> {
  if (!isSafeRecordId(id)) throw new ConversationChangedError("Unknown conversation.");
  const ref = conversations(uid).doc(id);
  return getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? readConversation(snapshot.id, snapshot.data()) : null;
    if (!current) throw new ConversationChangedError("Unknown conversation.");
    if (current.messages.length !== expectedCount) throw new ConversationChangedError("The conversation has moved on.");
    if (current.messages.length + messages.length > CONVERSATION_MAX_MESSAGES) throw new ConversationFullError("Conversation is full.");
    /* A reply is being generated for the current last message: a new one would leave it answering the wrong thing. */
    if (replyInFlight(current.replyAttempt, Date.now(), REPLY_STALE_MS)) throw new ReplyInProgressError("The coach is replying.");
    const next = [...current.messages, ...messages];
    const updatedAt = messages.at(-1)?.at ?? new Date().toISOString();
    transaction.update(ref, { messages: next, messageCount: next.length, preview: previewOf(next), updatedAt });
    return { ...current, messages: next, updatedAt };
  });
}

/* ──────────────────────────────────────────────────────── reply attempts ───── */

export type Reservation =
  | { kind: "reserved"; attempt: ReplyAttempt; conversation: Conversation }
  | { kind: "missing" }
  | { kind: "answered"; conversation: Conversation }
  | { kind: "full"; conversation: Conversation }
  | { kind: "in-progress"; conversation: Conversation }
  | { kind: "unresolved"; conversation: Conversation }
  | { kind: "failed"; reason: string | null; conversation: Conversation };

/**
 * Reserves the one reply owed to the conversation's last trader message, before any model call.
 *
 * Runs entirely inside a Firestore transaction and only reads and writes the conversation, so
 * a transaction retry repeats this decision and nothing else: the model is called by the
 * caller, after this has committed, and only with the attempt it returned.
 *
 * `retryOf` is the trader explicitly asking again, naming the settled attempt they saw fail.
 * It is the retry's identity, and it is good once:
 *
 *   - no attempt yet for the owed message   reserve (retryOf must be null; a retry naming
 *                                           an attempt that is gone is refused)
 *   - an attempt in flight                  never replaced
 *   - a settled or stale attempt            replaced only by a retry naming that attempt's id.
 *                                           The replacement has a new id, so a replayed or
 *                                           concurrent copy of the same retry no longer
 *                                           matches, whatever happened to the replacement.
 */
export async function reserveReply(uid: string, id: string, retryOf: string | null): Promise<Reservation> {
  if (!isSafeRecordId(id)) return { kind: "missing" };
  const ref = conversations(uid).doc(id);
  return getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? readConversation(snapshot.id, snapshot.data()) : null;
    if (!current) return { kind: "missing" } as const;
    if (!awaitingReply(current.messages)) return { kind: "answered", conversation: current } as const;
    if (current.messages.length >= CONVERSATION_MAX_MESSAGES) return { kind: "full", conversation: current } as const;

    const owed = current.messages.at(-1)!;
    const attempt = current.replyAttempt;
    const previous = attempt && attempt.forMessageId === owed.id ? attempt : null;
    const now = Date.now();
    if (previous) {
      if (replyInFlight(previous, now, REPLY_STALE_MS)) return { kind: "in-progress", conversation: current } as const;
      if (retryOf !== previous.id) {
        return previous.status === "failed"
          ? ({ kind: "failed", reason: previous.reason, conversation: current } as const)
          : ({ kind: "unresolved", conversation: current } as const);
      }
    } else if (retryOf !== null) {
      /* A retry of an attempt that is no longer the owed message's: already used, or never was. */
      return { kind: "unresolved", conversation: current } as const;
    }

    const reserved: ReplyAttempt = { id: randomUUID(), forMessageId: owed.id, status: "dispatching", reason: null, at: new Date(now).toISOString() };
    transaction.update(ref, { replyAttempt: reserved });
    return { kind: "reserved", attempt: reserved, conversation: { ...current, replyAttempt: reserved } } as const;
  });
}

export type Completion =
  | { kind: "stored"; conversation: Conversation }
  | { kind: "superseded"; conversation: Conversation | null }
  /* Nothing to store: the coach is never credited with an empty message. */
  | { kind: "refused" };

/**
 * Stores the reply an attempt produced, as the coach's message, and clears the attempt.
 *
 * The message takes the attempt's id, so completing the same attempt twice stores it once.
 * If the attempt is no longer the conversation's (it was replaced after going stale, or the
 * conversation was deleted), nothing is written.
 */
export async function completeReply(uid: string, id: string, attemptId: string, text: string): Promise<Completion> {
  if (typeof text !== "string" || text.trim().length === 0) return { kind: "refused" };
  if (!isSafeRecordId(id)) return { kind: "superseded", conversation: null };
  const ref = conversations(uid).doc(id);
  return getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? readConversation(snapshot.id, snapshot.data()) : null;
    if (!current) return { kind: "superseded", conversation: null } as const;
    if (current.messages.some((m) => m.id === attemptId)) return { kind: "stored", conversation: current } as const;
    const attempt = current.replyAttempt;
    if (!attempt || attempt.id !== attemptId || current.messages.at(-1)?.id !== attempt.forMessageId || current.messages.length >= CONVERSATION_MAX_MESSAGES) {
      return { kind: "superseded", conversation: current } as const;
    }
    const next = [...current.messages, newMessage("coach", "model", text, new Date().toISOString(), attemptId)];
    const updatedAt = next.at(-1)!.at;
    transaction.update(ref, { messages: next, messageCount: next.length, preview: previewOf(next), replyAttempt: null, updatedAt });
    return { kind: "stored", conversation: { ...current, messages: next, replyAttempt: null, updatedAt } } as const;
  });
}

/** Records how an attempt ended without a reply. Only the attempt that is still current is touched. */
export async function settleReplyAttempt(uid: string, id: string, attemptId: string, status: "failed" | "unresolved", reason: string): Promise<void> {
  if (!isSafeRecordId(id)) return;
  const ref = conversations(uid).doc(id);
  await getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? readConversation(snapshot.id, snapshot.data()) : null;
    if (!current?.replyAttempt || current.replyAttempt.id !== attemptId) return;
    transaction.update(ref, { replyAttempt: { ...current.replyAttempt, status, reason } });
  });
}

export async function deleteConversation(uid: string, id: string): Promise<void> {
  if (!isSafeRecordId(id)) return;
  await conversations(uid).doc(id).delete();
}

/* ─────────────────────────────────────────────────────────── commitments ───── */

const COMMITMENT_LIST_LIMIT = 30;

/** Most recent first. Active ones are what the room and the coach are shown. */
export async function listCommitments(uid: string): Promise<Commitment[]> {
  const snapshot = await commitments(uid).orderBy("createdAt", "desc").limit(COMMITMENT_LIST_LIMIT).get();
  return snapshot.docs.flatMap((doc) => {
    const commitment = readCommitment(doc.id, doc.data());
    return commitment ? [commitment] : [];
  });
}

export async function listActiveCommitments(uid: string): Promise<Commitment[]> {
  return (await listCommitments(uid)).filter((c) => c.status === "active").slice(0, ACTIVE_COMMITMENTS_MAX);
}

/** A new active commitment, unless the trader already holds the most they can. */
export async function createCommitment(uid: string, text: string, conversationId: string | null): Promise<string> {
  const ref = commitments(uid).doc();
  const now = new Date().toISOString();
  await getAdminDb().runTransaction(async (transaction) => {
    const recent = await transaction.get(commitments(uid).orderBy("createdAt", "desc").limit(COMMITMENT_LIST_LIMIT));
    const active = recent.docs.filter((doc) => doc.get("status") === "active").length;
    if (active >= ACTIVE_COMMITMENTS_MAX) throw new CommitmentLimitError("Too many active commitments.");
    transaction.set(ref, {
      version: VERSION,
      text,
      status: "active",
      conversationId: conversationId && isSafeRecordId(conversationId) ? conversationId : null,
      createdAt: now,
      updatedAt: now,
    });
  });
  return ref.id;
}

export async function setCommitmentStatus(uid: string, id: string, status: Exclude<CommitmentStatus, "active">): Promise<boolean> {
  if (!isSafeRecordId(id)) return false;
  const ref = commitments(uid).doc(id);
  return getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists || snapshot.get("status") !== "active") return false;
    transaction.update(ref, { status, updatedAt: new Date().toISOString() });
    return true;
  });
}

/* ──────────────────────────────────────────────────────────────── usage ───── */

/** COACH-CAP-001 (King): the daily limit's day is Vertsai's own day, midnight to midnight in this zone, DST included. */
export const USAGE_TIME_ZONE = "America/Edmonton";

const usageDayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: USAGE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * The daily count's document id: "mt-" and the YYYY-MM-DD date in USAGE_TIME_ZONE.
 *
 * What happens on deploy day: counts were kept under bare UTC dates ("2026-10-17"), and a UTC date
 * and a Mountain date look alike, so reusing bare keys would carry replies made since 6 PM MT into
 * the next Mountain day. The "mt-" prefix starts every trader's count fresh at deploy instead: the
 * old UTC documents are simply never read again (no error, no lockout); the worst case is one day
 * with a few more replies than the limit. Same collection, Admin SDK only, so no rules change.
 */
export const usageDay = (at = new Date()): string => {
  const parts = Object.fromEntries(usageDayFormat.formatToParts(at).map((part) => [part.type, part.value]));
  return `mt-${parts.year}-${parts.month}-${parts.day}`;
};

/** Coach replies the model has written for this trader today (America/Edmonton). */
export async function repliesToday(uid: string): Promise<number> {
  const snapshot = await usage(uid).doc(usageDay()).get();
  const replies = snapshot.exists ? snapshot.get("replies") : 0;
  return typeof replies === "number" && Number.isFinite(replies) ? replies : 0;
}

export async function countReply(uid: string): Promise<void> {
  const ref = usage(uid).doc(usageDay());
  await getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const replies = snapshot.exists && typeof snapshot.get("replies") === "number" ? (snapshot.get("replies") as number) : 0;
    transaction.set(ref, { replies: replies + 1, updatedAt: new Date().toISOString() }, { merge: true });
  });
}

/**
 * COACH-CAP-001: the daily limit, atomically. One reply is reserved in a transaction before the
 * model is called (null when today's limit is reached), and given back with releaseDailyReply when
 * no reply is stored. Returns the day key it was counted against, so the release hits the same day.
 */
export async function reserveDailyReply(uid: string, limit: number): Promise<string | null> {
  const day = usageDay();
  const ref = usage(uid).doc(day);
  return getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const replies = snapshot.exists && typeof snapshot.get("replies") === "number" ? (snapshot.get("replies") as number) : 0;
    if (replies >= limit) return null;
    transaction.set(ref, { replies: replies + 1, updatedAt: new Date().toISOString() }, { merge: true });
    return day;
  });
}

export async function releaseDailyReply(uid: string, day: string): Promise<void> {
  const ref = usage(uid).doc(day);
  await getAdminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const replies = snapshot.exists && typeof snapshot.get("replies") === "number" ? (snapshot.get("replies") as number) : 0;
    transaction.set(ref, { replies: Math.max(0, replies - 1), updatedAt: new Date().toISOString() }, { merge: true });
  });
}
