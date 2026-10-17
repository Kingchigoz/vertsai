/**
 * One coach reply, from request to stored message: the order of checks that decides whether
 * Gemini is called at all, and that it is called at most once per reply owed.
 *
 *   1. who is asking        a verified session, or nothing happens
 *   2. whose conversation   read beneath that uid only; another trader's id does not resolve
 *   3. is a reply owed      the last word is the trader's, or the stored conversation is returned
 *   4. is this the app      the browser's limited-use App Check token, verified for this app and
 *                           project. A token that is presented is always verified, even while
 *                           replies are disabled; a missing one is refused unless they are
 *   5. may Coach reply      enabled, room in the conversation, today's limit not reached
 *   5b. allowance           COACH-CAP-001: one of a capped trial's replies, then one of today's
 *                           replies, each reserved in a transaction. Every path below that stores
 *                           no reply gives both back
 *   6. reserve              a transaction claims the reply for this request (lib/firestore)
 *   6b. finance             only now, and only if the trader's words make it relevant: one
 *                           account's Finance (lib/firestore/coach-finance). Never before the
 *                           reservation, so a refused or duplicate request reads nothing
 *   6c. history             likewise: one account's trading history, only when the trader asks
 *                           for it (lib/firestore/coach-memory), bounded and computed by Vertsai
 *   7. bound                the prompt, built from the reserved copy, within CONTEXT_BUDGET
 *   8. dispatch             one call, outside every transaction, with that token
 *   9. settle               store the reply under the attempt's id, or record why not
 *
 * Every step before 8 that refuses spends nothing. Nothing here retries: a failure is
 * recorded and reported, and only the trader asking again starts another attempt. An unknown
 * outcome (step 8 with no answer) is recorded as unresolved for the same reason.
 *
 * Pure: everything it touches is passed in, so the whole sequence is tested with stand-ins.
 */

import type { Coach, CoachProfile } from "./coach.ts";
import { buildCoachPrompt, figuresNotInEvidence, readGeminiResponse, type CoachPrompt } from "./coach-ai.ts";
import { classifyProviderError, isFailureCategory, problemFor, type FailureCategory, type ReplyProblem } from "./coach-errors.ts";
import type { TrialReservation } from "./coach-cap.ts";
import { CONVERSATION_MAX_MESSAGES, awaitingReply, type Commitment, type Conversation, type ReplyAttempt, type FactSheet } from "./coach-room.ts";

type Reservation =
  | { kind: "reserved"; attempt: ReplyAttempt; conversation: Conversation }
  | { kind: "missing" }
  | { kind: "answered" | "full" | "in-progress" | "unresolved"; conversation: Conversation }
  | { kind: "failed"; reason: string | null; conversation: Conversation };

type Completion = { kind: "stored"; conversation: Conversation } | { kind: "superseded"; conversation: Conversation | null } | { kind: "refused" };

export interface ReplyDeps {
  /** Whether the real Coach may reach the model in this environment at all. */
  enabled(): boolean;
  coachFor(conversation: Conversation): Coach;
  getConversation(uid: string, id: string): Promise<Conversation | null>;
  activeCommitments(uid: string): Promise<Pick<Commitment, "text">[]>;
  repliesToday(uid: string): Promise<number>;
  dailyLimit: number;
  countReply(uid: string): Promise<void>;
  /**
   * COACH-CAP-001: today's limit, atomically: reserves one reply (the day key it counted against),
   * or null when the limit is reached. Without it, repliesToday/countReply decide as before.
   */
  reserveDaily?(uid: string, limit: number): Promise<string | null>;
  /** Gives back a reply reserveDaily took, when none was stored. */
  releaseDaily?(uid: string, day: string): Promise<void>;
  /** COACH-CAP-001: the trial's Coach allowance (lib/coach-cap). Without it, no trial cap. */
  trialCap?(uid: string): Promise<TrialReservation>;
  /** True only for a token App Check signed, for this project and this web app. */
  verifyAppCheck(token: string): Promise<boolean>;
  reserve(uid: string, id: string, retryOf: string | null): Promise<Reservation>;
  complete(uid: string, id: string, attemptId: string, text: string): Promise<Completion>;
  settle(uid: string, id: string, attemptId: string, status: "failed" | "unresolved", reason: FailureCategory): Promise<void>;
  /** The model call. Resolves to the provider's response; throws whatever the provider throws. */
  dispatch(prompt: CoachPrompt, appCheckToken: string): Promise<unknown>;
  /**
   * Vertsai Finance for this reply, when the trader's words make it relevant (lib/firestore/coach-finance).
   * Returns the conversation the prompt is built from. Optional: without it, no Finance is read.
   */
  prepareFinance?(uid: string, conversation: Conversation): Promise<Conversation>;
  /**
   * Trading history for this reply, when the trader asks for it (lib/firestore/coach-memory). Returns
   * the conversation the prompt is built from. Optional: without it, no history is read.
   */
  prepareMemory?(uid: string, conversation: Conversation): Promise<Conversation>;
  /** Fresh owned-trade Journal evidence, after reservation; never cached with financial memory. */
  prepareJournal?(uid: string, conversation: Conversation): Promise<{sheet:FactSheet;at:string}|null>;
  /** One line per outcome: a category and, at most, an HTTP status. Never provider text. */
  log(line: string): void;
}

export interface ReplyRequest {
  /** From the verified session cookie; null when there is none. */
  uid: string | null;
  profile: CoachProfile;
  conversationId: string;
  appCheckToken: unknown;
  /**
   * The trader pressed "ask again", naming the settled attempt they are retrying. Only this
   * may replace a failed or unresolved attempt, and only once (lib/firestore reserveReply).
   */
  retryOf: string | null;
}

export interface ReplyOutcome {
  conversation: Conversation | null;
  problem: ReplyProblem;
  /** Internal: why, for the log and tests. Never sent to the browser. */
  category: FailureCategory | null;
  /** How many model calls this request made: 0 or 1. */
  dispatched: 0 | 1;
  /** The attempt a trader asking again would be retrying, if the owed reply has one. */
  retryOf: string | null;
  /** What became of the App Check token: never the token itself. */
  appCheck: AppCheckResult;
  /**
   * Money amounts or percentages in a stored reply that were in nothing the coach was given:
   * figures the model derived, against the evidence contract. Counted for review, not stored
   * or logged as text, and not (yet) a reason to refuse the reply.
   */
  derivedFigures?: number;
  /** COACH-CAP-001: replies a capped trial has left after this request; absent when uncapped. */
  trialRepliesLeft?: number;
}

export type AppCheckResult = "unchecked" | "absent" | "rejected" | "verified";

/** The owed message's latest attempt, which an explicit retry must name. */
function retryIdentity(conversation: Conversation | null): string | null {
  const attempt = conversation?.replyAttempt;
  return attempt && attempt.forMessageId === conversation!.messages.at(-1)?.id ? attempt.id : null;
}

const TOKEN_MAX = 4096;

export async function runCoachReply(deps: ReplyDeps, request: ReplyRequest): Promise<ReplyOutcome> {
  let appCheck: AppCheckResult = "unchecked";
  const refuse = (category: FailureCategory, conversation: Conversation | null): ReplyOutcome => {
    deps.log(`[coach] no reply: ${category}`);
    return { conversation, problem: problemFor(category), category, dispatched: 0, retryOf: retryIdentity(conversation), appCheck };
  };
  const answered = (conversation: Conversation | null, dispatched: 0 | 1): ReplyOutcome => ({ conversation, problem: null, category: null, dispatched, retryOf: null, appCheck });

  if (!request.uid) return refuse("session", null);
  const uid = request.uid;

  const conversation = await deps.getConversation(uid, request.conversationId);
  if (!conversation) return refuse("not-found", null);
  if (!awaitingReply(conversation.messages)) return answered(conversation, 0);

  const token = request.appCheckToken;
  if (typeof token === "string" && token.length > 0) {
    appCheck = token.length <= TOKEN_MAX && (await deps.verifyAppCheck(token)) ? "verified" : "rejected";
    if (appCheck === "rejected") return refuse("app-check", conversation);
  } else {
    appCheck = "absent";
    /* Disabled, a browser that cannot attest is simply where Coach can't reply yet. Enabled, it is refused. */
    if (deps.enabled()) return refuse("app-check", conversation);
  }

  if (!deps.enabled()) return refuse("unconfigured", conversation);
  if (typeof token !== "string") return refuse("app-check", conversation);
  const appCheckToken: string = token;
  if (conversation.messages.length >= CONVERSATION_MAX_MESSAGES) return refuse("full", conversation);

  /* COACH-CAP-001: the allowance is taken before anything is reserved or read, and given back below when no reply is stored. */
  const releases: (() => Promise<void>)[] = [];
  const releaseAll = async () => {
    for (const release of releases.splice(0)) await release().catch(() => deps.log("[coach] could not give back a reply allowance"));
  };
  let trialLeft: number | undefined;
  if (deps.trialCap) {
    let trial: TrialReservation;
    try {
      trial = await deps.trialCap(uid);
    } catch (error) {
      await releaseAll();
      throw error;
    }
    if (trial.kind === "limit") {
      return { ...refuse("trial-limit", conversation), trialRepliesLeft: 0 };
    }
    if (trial.kind === "reserved") {
      trialLeft = trial.left;
      releases.push(() => trial.release().then(() => { trialLeft = (trialLeft ?? 0) + 1; }));
    }
  }

  /* The trial's own limit is checked first, so a trader whose trial is used up is told that, not the daily limit. */
  const withLeft = (outcome: ReplyOutcome): ReplyOutcome => (trialLeft === undefined ? outcome : { ...outcome, trialRepliesLeft: trialLeft });
  try {
    if (deps.reserveDaily) {
      const day = await deps.reserveDaily(uid, deps.dailyLimit);
      if (day === null) {
        await releaseAll();
        return withLeft(refuse("limit", conversation));
      }
      releases.push(() => deps.releaseDaily ? deps.releaseDaily(uid, day) : Promise.resolve());
    } else if ((await deps.repliesToday(uid)) >= deps.dailyLimit) {
      await releaseAll();
      return withLeft(refuse("limit", conversation));
    }
  } catch (error) {
    await releaseAll();
    throw error;
  }

  let kept = false;
  let outcome: ReplyOutcome;
  try {
    outcome = await reserveAndReply();
  } finally {
    if (!kept) await releaseAll();
  }
  return withLeft(outcome);

  async function reserveAndReply(): Promise<ReplyOutcome> {
    const reservation = await deps.reserve(uid, request.conversationId, request.retryOf);
    switch (reservation.kind) {
      case "missing":
        return refuse("not-found", null);
      case "answered":
        return answered(reservation.conversation, 0);
      case "full":
      case "in-progress":
      case "unresolved":
        return refuse(reservation.kind, reservation.conversation);
      case "failed":
        return refuse(isFailureCategory(reservation.reason) ? reservation.reason : "unresolved", reservation.conversation);
    }

    const { attempt } = reservation;
    const settle = async (status: "failed" | "unresolved", category: FailureCategory, dispatched: 0 | 1): Promise<ReplyOutcome> => {
      await deps.settle(uid, request.conversationId, attempt.id, status, category).catch(() => deps.log("[coach] could not settle a reply attempt"));
      return { ...refuse(category, reservation.conversation), dispatched, retryOf: attempt.id };
    };

    let prepared = reservation.conversation;
    if (deps.prepareFinance) {
      try {
        prepared = await deps.prepareFinance(uid, reservation.conversation);
      } catch {
        deps.log("[coach] could not prepare Finance; replying without it");
      }
    }
    if (deps.prepareMemory) {
      try {
        prepared = await deps.prepareMemory(uid, prepared);
      } catch {
        deps.log("[coach] could not prepare trading history; replying without it");
      }
    }
    let journal: {sheet:FactSheet;at:string}|null = null;
    if (deps.prepareJournal) {
      try { journal = await deps.prepareJournal(uid, prepared); }
      catch { deps.log("[coach] could not load requested Journal evidence"); return settle("failed", "unavailable", 0); }
    }
    const built = buildCoachPrompt(deps.coachFor(prepared), request.profile, prepared, await deps.activeCommitments(uid), journal);
    if (!built.ok) return settle("failed", "oversized", 0);

    let response: unknown;
    const started = Date.now();
    try {
      response = await deps.dispatch(built.prompt, appCheckToken);
      deps.log(generationLine(response, Date.now() - started, built));
    } catch (error) {
      const failure = classifyProviderError(error);
      deps.log(`[coach] provider failure: ${failure.category}${failure.status ? ` (${failure.status})` : ""}`);
      return settle(failure.dispatch === "unknown" ? "unresolved" : "failed", failure.category, 1);
    }

    /* readGeminiResponse validates every level and does not throw; this is the backstop that keeps an attempt from being left dispatching. */
    let result: ReturnType<typeof readGeminiResponse>;
    try {
      result = readGeminiResponse(response);
    } catch {
      result = { ok: false, reason: "malformed" };
    }
    if (!result.ok) return settle("failed", result.reason, 1);

    const completion = await deps.complete(uid, request.conversationId, attempt.id, result.text);
    if (completion.kind === "refused") return settle("failed", "empty", 1);
    if (completion.kind === "superseded") {
      deps.log("[coach] reply superseded before it could be stored");
      const latest = completion.conversation;
      return { conversation: latest, problem: latest && awaitingReply(latest.messages) ? "waiting" : null, category: "in-progress", dispatched: 1, retryOf: retryIdentity(latest), appCheck };
    }
    kept = true;
    /* With reserveDaily the reply was counted when it was reserved. */
    if (!deps.reserveDaily) await deps.countReply(uid).catch(() => deps.log("[coach] could not count a reply"));
    const derived = figuresNotInEvidence(result.text, [built.prompt.system, ...built.prompt.turns.map((turn) => turn.text)]).length;
    if (derived > 0) deps.log(`[coach] reply states ${derived} figure(s) Vertsai did not give it`);
    return { ...answered(completion.conversation, 1), derivedFigures: derived };
  }
}

/**
 * One line per generation for the server log: what it cost and what it was built from, never
 * what it said. Read defensively; a response this cannot read still logs, as unknowns.
 */
function generationLine(response: unknown, ms: number, built: { prompt: CoachPrompt; evidence: string; omittedMessages: number; omittedFactRows: number }): string {
  const body = (response && typeof response === "object" ? response : {}) as { usageMetadata?: Record<string, unknown>; candidates?: unknown };
  const usage = body.usageMetadata && typeof body.usageMetadata === "object" ? body.usageMetadata : {};
  const count = (key: string) => (typeof usage[key] === "number" ? usage[key] : "?");
  const first = Array.isArray(body.candidates) ? (body.candidates[0] as { finishReason?: unknown } | undefined) : undefined;
  const finish = typeof first?.finishReason === "string" ? first.finishReason : "?";
  const history = built.prompt.turns.reduce((sum, turn) => sum + turn.text.length, 0);
  return (
    `[coach] generated: finish ${finish}, tokens in ${count("promptTokenCount")} out ${count("candidatesTokenCount")} thinking ${count("thoughtsTokenCount")} total ${count("totalTokenCount")}, ${ms} ms, ` +
    `instructions+evidence ${built.prompt.system.length} chars, history ${history} chars in ${built.prompt.turns.length} turns (${built.omittedMessages} older left out), evidence ${built.evidence}${built.omittedFactRows ? ` (${built.omittedFactRows} rows left out)` : ""}`
  );
}
