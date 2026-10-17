"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { paidAccessRefusal, reserveCoachTrialReply } from "@/lib/billing/access";
import { coachById, profileComplete, type CoachProfile } from "@/lib/coach";
import type { ReplyProblem } from "@/lib/coach-errors";
import { DAILY_REPLY_LIMIT, coachModelConfigured, dispatchCoachPrompt, verifyCoachAppCheck } from "@/lib/coach-provider";
import { runCoachReply, type ReplyDeps } from "@/lib/coach-reply";
import {
  PINNED_MAX,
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
import { SubjectNotFoundError, subjectChoices, subjectFacts, journalForReply, type SubjectChoice } from "@/lib/firestore/coach-context";
import { financeForReply } from "@/lib/firestore/coach-finance";
import { memoryForReply } from "@/lib/firestore/coach-memory";
import {
  CommitmentLimitError,
  ConversationChangedError,
  ConversationFullError,
  ReplyInProgressError,
  appendMessages,
  completeReply,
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
  releaseDailyReply,
  reserveDailyReply,
  reserveReply,
  setCommitmentStatus,
  setConversationPinned,
  settleReplyAttempt,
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
 * or anything else a page does never calls it. Both go through lib/coach-reply, which
 * reserves the reply before calling the model so it is generated at most once.
 */

async function requireTrader(): Promise<{ uid: string; profile: CoachProfile }> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");
  const profile = await getCoachProfile(user.uid);
  if (!profileComplete(profile)) redirect("/app/ai-coach");
  return { uid: user.uid, profile };
}

/** Why the coach did not reply, said to the trader. Null when it did. */
export type { ReplyProblem };

const replyDeps: ReplyDeps = {
  enabled: coachModelConfigured,
  coachFor: (conversation) => coachById(conversation.coachId)!,
  getConversation,
  activeCommitments: listActiveCommitments,
  repliesToday,
  dailyLimit: DAILY_REPLY_LIMIT,
  countReply,
  /* COACH-CAP-001: today's limit and the trial's allowance, each reserved atomically before the model is called. */
  reserveDaily: reserveDailyReply,
  releaseDaily: releaseDailyReply,
  trialCap: reserveCoachTrialReply,
  verifyAppCheck: verifyCoachAppCheck,
  reserve: reserveReply,
  complete: completeReply,
  settle: settleReplyAttempt,
  dispatch: dispatchCoachPrompt,
  prepareFinance: financeForReply,
  prepareMemory: (uid, conversation) => memoryForReply(uid, conversation),
  prepareJournal: journalForReply,
  log: (line) => console.error(line),
};

/**
 * The coach's reply to the end of a conversation, written and stored, or why not.
 * The trader's own words are already stored before this is called, whatever happens here.
 */
async function reply(
  uid: string,
  profile: CoachProfile,
  conversation: Conversation,
  appCheckToken: unknown,
  retryOf: string | null,
): Promise<{ conversation: Conversation; problem: ReplyProblem; retryOf: string | null; trialRepliesLeft?: number }> {
  const outcome = await runCoachReply(replyDeps, { uid, profile, conversationId: conversation.id, appCheckToken, retryOf });
  /* Development proof that the boundary is wired while replies are off. The outcome only, never the token. */
  if (outcome.category === "unconfigured" && process.env.NODE_ENV === "development") {
    console.info(`[coach] App Check ${outcome.appCheck}; replies are disabled, nothing was sent to the model`);
  }
  return { conversation: outcome.conversation ?? conversation, problem: outcome.problem, retryOf: outcome.retryOf, trialRepliesLeft: outcome.trialRepliesLeft };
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
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { error: refusal };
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

    const context = await subjectFacts(uid, subject, profile, first?.text);
    const question = openingQuestion(profile.coachId!, subject);
    id = await createConversation(uid, {
      coachId: profile.coachId!,
      subject,
      title: first ? titleFromText(first.text) : context.title,
      facts: context.facts,
      accountScope: context.accountScope,
      messages: first ? [first] : question ? [newMessage("coach", "written", question)] : [],
    });
    if (first) {
      const conversation = await getConversation(uid, id);
      if (conversation) await reply(uid, profile, conversation, formData.get("appCheckToken"), null);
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

/**
 * `retryOf` is the attempt an "ask again" would retry, handed back so the browser can name it:
 * a retry is good once, for that attempt only.
 */
export type ConversationResult =
  | { ok: true; messages: CoachMessage[]; problem: ReplyProblem; retryOf?: string | null; trialRepliesLeft?: number }
  | { ok: false; error: string; messages?: CoachMessage[] };

/**
 * The trader says something; it is stored, and then the coach replies if it can.
 * `appCheckToken` is the browser's limited-use App Check token, spent on that one reply.
 */
export async function sendMessageAction(conversationId: string, expectedCount: number, text: string, appCheckToken?: string): Promise<ConversationResult> {
  const { uid, profile } = await requireTrader();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { ok: false, error: refusal };
  const message = readMessageText(text);
  if (!message.ok) return { ok: false, error: message.reason };
  if (!isSafeRecordId(conversationId) || !Number.isInteger(expectedCount)) return { ok: false, error: "That conversation isn't available." };

  let conversation: Conversation;
  try {
    conversation = await appendMessages(uid, conversationId, expectedCount, [newMessage("trader", "trader", message.text)]);
  } catch (error) {
    if (error instanceof ConversationFullError) return { ok: false, error: "This conversation is full. Start a new one to keep going." };
    if (error instanceof ReplyInProgressError) {
      const latest = await getConversation(uid, conversationId);
      return { ok: false, error: "Your coach is still replying in another window. Your message is still in the box.", messages: latest?.messages };
    }
    if (error instanceof ConversationChangedError) {
      const latest = await getConversation(uid, conversationId);
      return { ok: false, error: "This conversation changed in another window. Here it is as it stands.", messages: latest?.messages };
    }
    console.error("[coach] could not save a message", error);
    return { ok: false, error: "That didn't send. Your message is still in the box, so try again." };
  }

  try {
    const result = await reply(uid, profile, conversation, appCheckToken, null);
    revalidatePath("/app/ai-coach", "layout");
    return { ok: true, messages: result.conversation.messages, problem: result.problem, retryOf: result.retryOf, trialRepliesLeft: result.trialRepliesLeft };
  } catch (error) {
    console.error("[coach] could not store a reply", error);
    revalidatePath("/app/ai-coach", "layout");
    return { ok: true, messages: conversation.messages, problem: "failed" };
  }
}

/**
 * The trader asks again for a reply to their last message, when one did not arrive. The only
 * path that may start a new attempt after a failed or unresolved one, and only by naming that
 * attempt (`retryOf`, as the last result or the page handed it over). Replaying the same retry,
 * or sending it twice at once, starts at most one.
 */
export async function requestReplyAction(conversationId: string, retryOf: string | null, appCheckToken?: string): Promise<ConversationResult> {
  const { uid, profile } = await requireTrader();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { ok: false, error: refusal };
  const conversation = await getConversation(uid, conversationId);
  if (!conversation) return { ok: false, error: "That conversation isn't available." };
  try {
    const result = await reply(uid, profile, conversation, appCheckToken, isSafeRecordId(retryOf) ? retryOf : null);
    revalidatePath("/app/ai-coach", "layout");
    return { ok: true, messages: result.conversation.messages, problem: result.problem, retryOf: result.retryOf, trialRepliesLeft: result.trialRepliesLeft };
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
export type PinResult = { ok: true; pinned: boolean } | { ok: false; error: string };

/**
 * Pins or unpins one of the trader's own conversations at the head of their history. Metadata
 * only: it reads and writes nothing the coach is given, and never reaches the language model.
 * An id that is not the trader's own is simply not found beneath their uid.
 */
export async function pinConversationAction(conversationId: unknown, pinned: unknown): Promise<PinResult> {
  const { uid } = await requireTrader();
  if (typeof conversationId !== "string" || typeof pinned !== "boolean") return { ok: false, error: "That didn't work. Try again." };
  try {
    const outcome = await setConversationPinned(uid, conversationId, pinned);
    if (outcome === "limit") return { ok: false, error: `You can pin ${PINNED_MAX} conversations. Unpin one to pin this.` };
    if (outcome === "missing") return { ok: false, error: "This conversation isn't here any more." };
    revalidatePath("/app/ai-coach", "layout");
    return { ok: true, pinned: outcome === "pinned" };
  } catch (error) {
    console.error("[coach] could not change a pin", error);
    return { ok: false, error: "That didn't save. Try again." };
  }
}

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
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { error: refusal, saved: state.saved };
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
  if (await paidAccessRefusal(uid)) return;
  const id = formData.get("commitmentId");
  const status = formData.get("status");
  if (typeof id !== "string" || (status !== "kept" && status !== "released")) return;
  await setCommitmentStatus(uid, id, status);
  revalidatePath("/app/ai-coach", "layout");
}
