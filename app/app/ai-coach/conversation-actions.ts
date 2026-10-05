"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { coachById, profileComplete, type CoachProfile } from "@/lib/coach";
import { modelTurns, systemInstruction, type ReplyResult } from "@/lib/coach-ai";
import { DAILY_REPLY_LIMIT, coachModelConfigured, generateCoachReply } from "@/lib/coach-provider";
import {
  CONVERSATION_MAX_MESSAGES,
  awaitingReply,
  isSafeRecordId,
  openingQuestion,
  readCommitmentText,
  readMessageText,
  subjectFromForm,
  titleFromText,
  type CoachMessage,
  type Conversation,
  type ConversationSummary,
} from "@/lib/coach-room";
import { getCoachProfile } from "@/lib/firestore/coach";
import { SubjectNotFoundError, subjectChoices, subjectFacts, type SubjectChoice } from "@/lib/firestore/coach-context";
import {
  CommitmentLimitError,
  ConversationChangedError,
  ConversationFullError,
  appendMessages,
  countReply,
  createCommitment,
  createConversation,
  deleteConversation,
  findConversation,
  getConversation,
  listActiveCommitments,
  listConversations,
  newMessage,
  repliesToday,
  setCommitmentStatus,
} from "@/lib/firestore/coach-conversations";

/**
 * Coaching mutations.
 *
 * Each is a public POST endpoint, so each establishes the trader from the verified session
 * cookie and reads every record it touches beneath that uid. None takes a uid, and an id
 * from the browser that is not the trader's own simply does not resolve.
 *
 * The language model is reached from exactly two places: sending a message, and asking
 * again for a reply that did not arrive. Starting a structured conversation, opening one,
 * or anything else a page does never calls it.
 */

async function requireTrader(): Promise<{ uid: string; profile: CoachProfile }> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");
  const profile = await getCoachProfile(user.uid);
  if (!profileComplete(profile)) redirect("/app/ai-coach");
  return { uid: user.uid, profile };
}

/** Why the coach did not reply, said to the trader. Null when it did. */
export type ReplyProblem = Exclude<ReplyResult, { ok: true }>["reason"] | "full" | null;

/**
 * The coach's reply to the end of a conversation, written and stored, or why not.
 * The trader's own words are already stored before this is called, whatever happens here.
 */
async function reply(uid: string, profile: CoachProfile, conversation: Conversation): Promise<{ conversation: Conversation; problem: ReplyProblem }> {
  if (!awaitingReply(conversation.messages)) return { conversation, problem: null };
  if (!coachModelConfigured()) return { conversation, problem: "unconfigured" };
  if (conversation.messages.length >= CONVERSATION_MAX_MESSAGES) return { conversation, problem: "full" };
  if ((await repliesToday(uid)) >= DAILY_REPLY_LIMIT) return { conversation, problem: "limit" };

  const coach = coachById(conversation.coachId)!;
  const commitments = await listActiveCommitments(uid);
  const result = await generateCoachReply(systemInstruction(coach, profile, conversation, commitments), modelTurns(conversation.messages));
  if (!result.ok) return { conversation, problem: result.reason };

  try {
    const next = await appendMessages(uid, conversation.id, conversation.messages.length, [newMessage("coach", "model", result.text)]);
    await countReply(uid).catch((error) => console.error("[coach] could not count a reply", error));
    return { conversation: next, problem: null };
  } catch (error) {
    if (error instanceof ConversationChangedError) {
      const latest = await getConversation(uid, conversation.id);
      return { conversation: latest ?? conversation, problem: null };
    }
    throw error;
  }
}

/* ───────────────────────────────────────────────────── starting a conversation ───── */

export interface StartState {
  error: string | null;
}

/**
 * Starts a conversation about a subject and opens it.
 *
 * A structured conversation opens with the coach's prepared question and Vertsai's facts:
 * no model call. An open conversation starts with what the trader wrote, and the coach
 * replies to it before the conversation opens.
 */
export async function startConversationAction(_state: StartState, formData: FormData): Promise<StartState> {
  const { uid, profile } = await requireTrader();
  const subject = subjectFromForm(formData);
  if (!subject) return { error: "That can't be started. Try again from Coach." };

  let first: CoachMessage | null = null;
  if (subject.kind === "open") {
    const text = readMessageText(formData.get("message"));
    if (!text.ok) return { error: text.reason };
    first = newMessage("trader", "trader", text.text);
  }

  let id: string;
  try {
    /* A trade, day or week already talked about is reopened, not started twice. */
    const existing = first ? null : await findConversation(uid, subject);
    if (existing) redirect(`/app/ai-coach/conversations/${existing}`);

    const context = await subjectFacts(uid, subject, profile);
    const question = openingQuestion(profile.coachId!, subject);
    id = await createConversation(uid, {
      coachId: profile.coachId!,
      subject,
      title: first ? titleFromText(first.text) : context.title,
      facts: context.facts,
      messages: first ? [first] : question ? [newMessage("coach", "written", question)] : [],
    });
    if (first) {
      const conversation = await getConversation(uid, id);
      if (conversation) await reply(uid, profile, conversation);
    }
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof SubjectNotFoundError) return { error: error.message };
    console.error("[coach] could not start a conversation", error);
    return { error: "That didn't start. Nothing was lost, so try again." };
  }
  revalidatePath("/app/ai-coach", "layout");
  redirect(`/app/ai-coach/conversations/${id}`);
}

/* ─────────────────────────────────────────────────────────── in a conversation ───── */

export type ConversationResult =
  | { ok: true; messages: CoachMessage[]; problem: ReplyProblem }
  | { ok: false; error: string; messages?: CoachMessage[] };

/** The trader says something; it is stored, and then the coach replies if it can. */
export async function sendMessageAction(conversationId: string, expectedCount: number, text: string): Promise<ConversationResult> {
  const { uid, profile } = await requireTrader();
  const message = readMessageText(text);
  if (!message.ok) return { ok: false, error: message.reason };
  if (!isSafeRecordId(conversationId) || !Number.isInteger(expectedCount)) return { ok: false, error: "That conversation isn't available." };

  let conversation: Conversation;
  try {
    conversation = await appendMessages(uid, conversationId, expectedCount, [newMessage("trader", "trader", message.text)]);
  } catch (error) {
    if (error instanceof ConversationFullError) return { ok: false, error: "This conversation is full. Start a new one to keep going." };
    if (error instanceof ConversationChangedError) {
      const latest = await getConversation(uid, conversationId);
      return { ok: false, error: "This conversation changed in another window. Here it is as it stands.", messages: latest?.messages };
    }
    console.error("[coach] could not save a message", error);
    return { ok: false, error: "That didn't send. Your message is still in the box, so try again." };
  }

  try {
    const result = await reply(uid, profile, conversation);
    revalidatePath("/app/ai-coach", "layout");
    return { ok: true, messages: result.conversation.messages, problem: result.problem };
  } catch (error) {
    console.error("[coach] could not store a reply", error);
    revalidatePath("/app/ai-coach", "layout");
    return { ok: true, messages: conversation.messages, problem: "failed" };
  }
}

/** Asks again for a reply to the trader's last message, when one did not arrive. */
export async function requestReplyAction(conversationId: string): Promise<ConversationResult> {
  const { uid, profile } = await requireTrader();
  const conversation = await getConversation(uid, conversationId);
  if (!conversation) return { ok: false, error: "That conversation isn't available." };
  try {
    const result = await reply(uid, profile, conversation);
    revalidatePath("/app/ai-coach", "layout");
    return { ok: true, messages: result.conversation.messages, problem: result.problem };
  } catch (error) {
    console.error("[coach] could not store a reply", error);
    return { ok: true, messages: conversation.messages, problem: "failed" };
  }
}

export async function deleteConversationAction(formData: FormData): Promise<void> {
  const { uid } = await requireTrader();
  const id = formData.get("conversationId");
  if (typeof id === "string") await deleteConversation(uid, id);
  revalidatePath("/app/ai-coach", "layout");
  redirect("/app/ai-coach");
}

/* ─────────────────────────────────────────────────────── choosing a subject ───── */

/** The history list, for the phone's sheet: read only when the trader opens it. */
export async function listConversationsAction(): Promise<ConversationSummary[] | null> {
  const { uid } = await requireTrader();
  try {
    return await listConversations(uid);
  } catch (error) {
    console.error("[coach] could not list conversations", error);
    return null;
  }
}

export async function subjectChoicesAction(kind: "trade" | "day" | "week"): Promise<SubjectChoice[] | null> {
  const { uid } = await requireTrader();
  if (kind !== "trade" && kind !== "day" && kind !== "week") return null;
  try {
    return await subjectChoices(uid, kind);
  } catch (error) {
    console.error("[coach] could not list subjects", error);
    return null;
  }
}

/* ─────────────────────────────────────────────────────────────── commitments ───── */

export interface CommitmentState {
  error: string | null;
  /** Bumped on success, so the form can clear itself. */
  saved: number;
}

export async function addCommitmentAction(state: CommitmentState, formData: FormData): Promise<CommitmentState> {
  const { uid } = await requireTrader();
  const text = readCommitmentText(formData.get("text"));
  if (!text.ok) return { error: text.reason, saved: state.saved };
  const conversationId = formData.get("conversationId");
  try {
    await createCommitment(uid, text.text, typeof conversationId === "string" && conversationId ? conversationId : null);
  } catch (error) {
    if (error instanceof CommitmentLimitError) return { error: "Three at a time. Mark one kept or let one go first.", saved: state.saved };
    console.error("[coach] could not save a commitment", error);
    return { error: "That didn't save. Try again.", saved: state.saved };
  }
  revalidatePath("/app/ai-coach", "layout");
  return { error: null, saved: state.saved + 1 };
}

export async function settleCommitmentAction(formData: FormData): Promise<void> {
  const { uid } = await requireTrader();
  const id = formData.get("commitmentId");
  const status = formData.get("status");
  if (typeof id !== "string" || (status !== "kept" && status !== "released")) return;
  await setCommitmentStatus(uid, id, status);
  revalidatePath("/app/ai-coach", "layout");
}
