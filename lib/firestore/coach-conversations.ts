import "server-only";

import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import {
  ACTIVE_COMMITMENTS_MAX,
  CONVERSATION_MAX_MESSAGES,
  isSafeRecordId,
  previewOf,
  readCommitment,
  readConversation,
  readConversationSummary,
  type CoachMessage,
  type Commitment,
  type CommitmentStatus,
  type Conversation,
  type ConversationSummary,
  type FactSheet,
  type Subject,
} from "@/lib/coach-room";
import type { CoachId } from "@/lib/coach";

/**
 * Coaching conversations, commitments and the daily reply count, beneath the trader's uid.
 *
 *   users/{uid}/coachConversations/{id}   one document per conversation, messages inside it
 *   users/{uid}/coachCommitments/{id}     what the trader agreed to work on
 *   users/{uid}/coachUsage/{yyyy-mm-dd}   how many coach replies the model wrote that day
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

export class ConversationFullError extends Error {}
export class ConversationChangedError extends Error {}
export class CommitmentLimitError extends Error {}

export function newMessage(role: CoachMessage["role"], origin: CoachMessage["origin"], text: string, at = new Date().toISOString()): CoachMessage {
  return { id: randomUUID(), role, origin, text, at };
}

/* ──────────────────────────────────────────────────────── conversations ───── */

export interface NewConversation {
  coachId: CoachId;
  subject: Subject;
  title: string;
  facts: FactSheet | null;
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
    factsAt: input.facts ? now : null,
    messages: input.messages,
    messageCount: input.messages.length,
    preview: previewOf(input.messages),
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

/** The history list: newest activity first, without the messages themselves. */
export const CONVERSATION_LIST_LIMIT = 40;
export async function listConversations(uid: string): Promise<ConversationSummary[]> {
  const snapshot = await conversations(uid)
    .select("coachId", "subject", "title", "preview", "messageCount", "updatedAt")
    .orderBy("updatedAt", "desc")
    .limit(CONVERSATION_LIST_LIMIT)
    .get();
  return snapshot.docs.flatMap((doc) => {
    const summary = readConversationSummary(doc.id, doc.data());
    return summary ? [summary] : [];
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
    const next = [...current.messages, ...messages];
    const updatedAt = messages.at(-1)?.at ?? new Date().toISOString();
    transaction.update(ref, { messages: next, messageCount: next.length, preview: previewOf(next), updatedAt });
    return { ...current, messages: next, updatedAt };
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

const usageDay = (at = new Date()) => at.toISOString().slice(0, 10);

/** Coach replies the model has written for this trader today (UTC). */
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
