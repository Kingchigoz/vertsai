/**
 * SUP-001: Sophia's operations, over a SupportStore. The server actions call these after their
 * own session or admin check; nothing here trusts a uid or a role from the request.
 *
 * Isolation rules this file holds to (tests/support-*):
 * - It never reads trade fields, a journal or any Coach record. A shared trade's existence under
 *   the trader's uid is checked by an injected dependency; only its reference (kind + id) is stored.
 * - Trader views are built field by field from the record (traderIssue); internal notes, the audit
 *   trail, the owner, evidence and any hold are never part of them.
 * - Every write that changes an issue's expireAt writes the same expireAt on every child in the
 *   same commit (syncChildren).
 */
import { answerQuestion, articleAnswer, criticalReportCategory, isPrivacyOfficerRequest, isPrivacyRequest, type SophiaAnswer } from "./answer.ts";
import { buildSophiaPrompt, hasSophiaSourceAttribution, type SophiaPrompt, type SophiaTitle } from "./prompt.ts";
import { approvedArticles, type KbArticle } from "./kb.ts";
import { SOPHIA_CRITICAL_HANDOFF, SUPPORT_ISSUE_LIMIT_REACHED, TRADER_AUTO_RESOLVED_LABEL, TRADER_STATUS_LABEL } from "./copy.ts";
import { holdCopyActive, holdSync, issueTombstone, type HoldCopy, type HoldSync, type TombstoneLog } from "./deletion-log.ts";
import { notifyIncidentResponse } from "./incident.ts";
import {
  accept,
  addDays,
  autoResolve,
  deadlineFor,
  deriveIssue,
  handOffToEngineering,
  holdCopyRepaired,
  holdDueForReview,
  holdFromCopy,
  holdLiftedByCopy,
  isOverdue,
  isPrivacyIssue,
  isResolved,
  linkDuplicate,
  liftHold,
  markFixed,
  markHoldReviewed,
  nextAction,
  noteAdded,
  placeHold,
  reassign,
  reopen,
  setExpireAt,
  teamReply,
  traderReply,
  type AuditDraft,
  type Change,
  SupportBadRequest,
  SupportTransitionError,
} from "./lifecycle.ts";
import { maskEmail } from "./mask.ts";
import {
  AUTO_RESOLVED_REASON,
  ISSUE_CHILD_COLLECTIONS,
  PRIVACY_REQUEST,
  PRIVACY_RESPONSE_DAYS,
  RESOLVED_RETENTION_DAYS,
  SUPPORT_COLLECTIONS as C,
  isHoldReason,
  isIssueCategory,
  isUrgentCategory,
  type Actor,
  type IssueCategory,
  type SupportChat,
  type SupportIssue,
} from "./model.ts";
import { issueDay, issueUsageId, reserveQuestion, sophiaDay, usageExpireAt, usageId, SOPHIA_DAILY_LIMIT, SUPPORT_ISSUE_DAILY_LIMIT } from "./rate-limit.ts";
import type { SupportContext, SupportDoc, SupportTx } from "./store.ts";
import { decodeIssueCursor } from "./queue-page.ts";

export class SupportNotFound extends Error {
  readonly status = 404;
  constructor() {
    super("not found");
    this.name = "SupportNotFound";
  }
}

export class SupportIssueLimitReached extends SupportTransitionError {
  readonly status = 429;
  constructor() {
    super(SUPPORT_ISSUE_LIMIT_REACHED);
    this.name = "SupportIssueLimitReached";
  }
}

export const MAX_TEXT = 4000;
const TRADE_ID = /^[A-Za-z0-9_-]{1,128}$/;

function text(value: unknown, min = 1): string {
  if (typeof value !== "string") throw new SupportTransitionError("text is required");
  const t = value.trim();
  if (t.length < min) throw new SupportTransitionError("text is required");
  if (t.length > MAX_TEXT) throw new SupportTransitionError("text is too long");
  return t;
}

const asIssue = (doc: SupportDoc) => doc as unknown as SupportIssue;
const asChat = (doc: SupportDoc) => doc as unknown as SupportChat;
const asDoc = (value: object) => value as unknown as SupportDoc;

/* ───────────────────────────────────────────────────────── issue commits ───── */

interface Loaded {
  issue: SupportIssue;
  children: Map<string, SupportDoc[]>;
}

async function loadIssue(tx: SupportTx, id: string): Promise<Loaded> {
  const doc = await tx.get(C.issues, id);
  if (!doc) throw new SupportNotFound();
  const children = new Map<string, SupportDoc[]>();
  for (const collection of ISSUE_CHILD_COLLECTIONS) children.set(collection, await tx.where(collection, "issueId", id));
  return { issue: asIssue(doc), children };
}

/** Writes the issue, its audit lines, and the issue's expireAt onto every child that differs. */
function commitIssue(tx: SupportTx, ctx: SupportContext, loaded: Loaded, issue: SupportIssue, audit: AuditDraft[]): void {
  tx.set(C.issues, asDoc(issue));
  const expireAt = issue.expireAt ?? null;
  const extra = issue.accountDeleted ? { accountDeleted: true as const, accountDeletedAt: issue.accountDeletedAt } : {};
  for (const [collection, docs] of loaded.children) {
    for (const child of docs) {
      const current = (child.expireAt as Date | undefined)?.getTime() ?? null;
      if (current === (expireAt?.getTime() ?? null)) continue;
      tx.set(collection as never, setExpireAt(child, expireAt));
    }
  }
  for (const line of audit) {
    tx.set(C.audit, asDoc(setExpireAt({ id: ctx.newId(), uid: issue.uid, issueId: issue.id, ...line, ...extra }, expireAt)));
  }
}

/** Load, settle any due auto-resolution (written back once, by "system"), then apply `step`. */
async function changeIssue(
  ctx: SupportContext,
  id: string,
  step: ((issue: SupportIssue, now: Date, loaded: Loaded) => Change | Promise<Change>) | null,
  after?: (tx: SupportTx, issue: SupportIssue) => void,
): Promise<SupportIssue> {
  return ctx.store.run(async (tx) => {
    const now = ctx.now();
    const loaded = await loadIssue(tx, id);
    let issue = loaded.issue;
    const audit: AuditDraft[] = [];
    const settled = autoResolve(issue, now);
    if (settled) {
      issue = settled.issue;
      audit.push(...settled.audit);
    }
    if (step) {
      const change = await step(issue, now, loaded);
      issue = change.issue;
      audit.push(...change.audit);
    }
    if (audit.length > 0) commitIssue(tx, ctx, loaded, issue, audit);
    after?.(tx, issue);
    return issue;
  });
}

/** The lazy write-back on read: past day 14 waiting on the trader, record the auto-resolution. */
export async function settleIssue(ctx: SupportContext, id: string): Promise<SupportIssue> {
  return changeIssue(ctx, id, null);
}

/* ─────────────────────────────────────────────────────────────── trader ───── */

export interface AskResult {
  chatId: string | null;
  issueId: string | null;
  answer: SophiaAnswer | null;
  limited: boolean;
}

export interface AskOptions {
  articles?: readonly KbArticle[];
  limit?: number;
  /**
   * Rewords the one approved article already chosen (Gemini through Firebase AI Logic, lib/support/
   * provider). Absent, or returning null, means the article's own text is the answer.
   */
  rephrase?: (prompt: SophiaPrompt) => Promise<string | null>;
  /** A gated model may choose one approved title after keyword matching misses. */
  select?: (question: string, titles: readonly SophiaTitle[]) => Promise<string | null>;
  /** The Privacy Officer role holder from config (lib/support/admin-config privacyOfficer), or null. */
  privacyOfficer?: string | null;
}

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function askRequestKey(uid: string, requestId: unknown): string | null {
  return typeof requestId === "string" && REQUEST_ID.test(requestId) ? `${uid}__req__${requestId.toLowerCase()}` : null;
}

function saveAskRequest(tx: SupportTx, ctx: SupportContext, key: string, uid: string, result: AskResult, pending = false): void {
  tx.set(C.usage, { id: key, uid, result, pending, expireAt: usageExpireAt(ctx.now()) });
}

async function replayAskRequest(ctx: SupportContext, key: string, request: SupportDoc): Promise<AskResult> {
  // A slow model call reserves a chat id without creating the chat yet. Never take over a
  // pending claim: even after a timeout, a retry must not make another paid model call.
  for (let attempt = 0; request.pending && attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    request = await ctx.store.run((tx) => tx.get(C.usage, key)) ?? request;
  }
  return request.result as AskResult;
}

/**
 * One question to Sophia. Decided in this order, before any model call:
 * a privacy request or complaint becomes a privacy_request issue for a person (never counted
 * against Sophia's message limit, subject to the issue cap, never answered by Sophia); then Sophia's
 * own daily limit; then the answer from approved articles only. After a keyword miss, an eligible
 * question may use the gated model to select an approved title; the body is supplied locally.
 */
export async function askSophia(ctx: SupportContext, trader: { uid: string; email: string | null }, input: { chatId: string | null; question: unknown; requestId?: unknown }, options: AskOptions = {}): Promise<AskResult> {
  const uid = trader.uid;
  const question = text(input.question);
  const requestKey = askRequestKey(uid, input.requestId);
  /*
   * Marco: a critical report (security, payment, data exposure, locked out) always reaches a person,
   * as an urgent issue, before anything else and whatever the daily limit. Never counted; no model.
   * It comes before the privacy check, so a data exposure is urgent, not a 30-day privacy request.
   */
  const critical = criticalReportCategory(question);
  const articles = options.articles ?? approvedArticles();
  let answer = critical ? null : answerQuestion(question, articles);
  if (!answer || answer.kind === "privacy") {
    const recorded = await ctx.store.run(async (tx) => {
      const prior = requestKey ? await tx.get(C.usage, requestKey) : null;
      if (prior) return { prior, issue: null, result: prior.result as AskResult };
      const issue = await createIssue(tx, ctx, trader, { chatId: input.chatId, category: critical ?? PRIVACY_REQUEST, summary: question }, { sophiaReply: answer?.text ?? SOPHIA_CRITICAL_HANDOFF, privacyOfficerHolder: options.privacyOfficer ?? null });
      const result = { chatId: issue.chatId, issueId: issue.id, answer, limited: false };
      if (requestKey) saveAskRequest(tx, ctx, requestKey, uid, result);
      return { prior: null, issue, result };
    });
    if (recorded.prior) return replayAskRequest(ctx, requestKey!, recorded.prior);
    if (recorded.issue?.urgent) await notifyIncidentResponse(recorded.issue);
    return recorded.result;
  }
  const reserved = await ctx.store.run(async (tx) => {
    const prior = requestKey ? await tx.get(C.usage, requestKey) : null;
    if (prior) return { kind: "replay" as const, prior };
    const now = ctx.now();
    const usageKey = usageId(uid, now);
    const usage = await tx.get(C.usage, usageKey);
    if (input.chatId) {
      const doc = await tx.get(C.chats, input.chatId);
      if (!doc || asChat(doc).uid !== uid) throw new SupportNotFound();
      if (asChat(doc).resolvedAt || asChat(doc).issueId) throw new SupportTransitionError("this chat has ended");
    }
    const next = reserveQuestion(usage?.count, options.limit ?? SOPHIA_DAILY_LIMIT);
    if (!next.ok) {
      const result = { chatId: input.chatId, issueId: null, answer: null, limited: true };
      if (requestKey) saveAskRequest(tx, ctx, requestKey, uid, result);
      return { kind: "limited" as const, result };
    }
    const chatId = input.chatId || (requestKey ? ctx.newId() : null);
    tx.set(C.usage, { id: usageKey, uid, day: sophiaDay(now), count: next.next, expireAt: usageExpireAt(now) });
    if (requestKey) {
      // Claim before the model call; the chat itself is created only with its first Q&A pair.
      saveAskRequest(tx, ctx, requestKey, uid, { chatId, issueId: null, answer: null, limited: false }, true);
    }
    return { kind: "reserved" as const, chatId };
  });
  if (reserved.kind === "replay") return replayAskRequest(ctx, requestKey!, reserved.prior);
  if (reserved.kind === "limited") return reserved.result;

  try {
    let selectedByModel = false;
    if (answer.kind === "no-answer" && answer.selectorEligible && options.select) {
      const approved = articles.filter((article) => article.approved);
      if (approved.length) {
        const selectedId = await options.select(question, approved.map(({ id, title }) => ({ id, title }))).catch(() => null);
        const selected = approved.find((article) => article.id === selectedId);
        if (selected) {
          answer = { kind: "article", text: articleAnswer(selected.body), articleId: selected.id, title: selected.title, article: selected };
          selectedByModel = true;
        }
      }
    }
    const resolvedAnswer = answer;
    let reply = resolvedAnswer.text;
    if (resolvedAnswer.kind === "article" && !selectedByModel && options.rephrase) {
      const reworded = await options.rephrase(buildSophiaPrompt(question, resolvedAnswer.article)).catch(() => null);
      if (reworded && !hasSophiaSourceAttribution(reworded, resolvedAnswer.article.title)) reply = articleAnswer(reworded);
    }
    return await ctx.store.run(async (tx) => {
      const now = ctx.now();
      const existing = input.chatId ? await tx.get(C.chats, input.chatId) : null;
      if (input.chatId && (!existing || asChat(existing).uid !== uid)) throw new SupportNotFound();
      const id = existing?.id ?? reserved.chatId ?? ctx.newId();
      tx.set(C.chats, asDoc({ ...(existing ?? { id, uid, issueId: null, createdAt: now, resolvedAt: null }), updatedAt: now }));
      tx.set(C.messages, { id: ctx.newId(), uid, chatId: id, issueId: null, from: "trader", text: question, articleId: null, createdAt: now });
      tx.set(C.messages, { id: ctx.newId(), uid, chatId: id, issueId: null, from: "sophia", text: reply, articleId: resolvedAnswer.articleId, createdAt: new Date(now.getTime() + 1) });
      const result = { chatId: id, issueId: null, answer: { ...resolvedAnswer, text: reply } as SophiaAnswer, limited: false };
      if (requestKey) saveAskRequest(tx, ctx, requestKey, uid, result);
      return result;
    });
  } catch (error) {
    // Keep the Sophia use charged before the model call; failures are not refunded.
    if (requestKey) {
      try {
        await ctx.store.run(async (tx) => {
          const request = await tx.get(C.usage, requestKey);
          if (request?.pending === true && (request.result as AskResult | undefined)?.chatId === reserved.chatId) {
            tx.delete(C.usage, requestKey);
          }
        });
      } catch {
        // Cleanup must not replace the original model or transaction error.
      }
    }
    throw error;
  }
}

/** The trader ends a chat that never became an issue: it and its messages expire in 30 days. */
export async function endChat(ctx: SupportContext, uid: string, chatId: string): Promise<void> {
  await ctx.store.run(async (tx) => {
    const now = ctx.now();
    const doc = await tx.get(C.chats, chatId);
    if (!doc || asChat(doc).uid !== uid) throw new SupportNotFound();
    const chat = asChat(doc);
    if (chat.issueId || chat.resolvedAt) return;
    const messages = await tx.where(C.messages, "chatId", chatId);
    const shared = await tx.where(C.sharedItems, "chatId", chatId);
    const expireAt = addDays(now, RESOLVED_RETENTION_DAYS);
    tx.set(C.chats, asDoc(setExpireAt({ ...chat, resolvedAt: now, updatedAt: now }, expireAt)));
    for (const m of messages) if (!m.issueId) tx.set(C.messages, setExpireAt(m, expireAt));
    for (const s of shared) if (!s.issueId) tx.set(C.sharedItems, setExpireAt(s, expireAt));
  });
}

/**
 * "Talk to a person": records an issue. A critical category is urgent and routed to Incident
 * Response (the urgent flag and the dashboard's incident queue; notifyIncidentResponse is the hook
 * for a future notification, a no-op in this release). The chat it came from, its messages and
 * shared items join the issue.
 */
export async function talkToPerson(
  ctx: SupportContext,
  trader: { uid: string; email: string | null },
  input: { chatId: string | null; category: unknown; summary: unknown },
  routing: { sophiaReply?: string | null; privacyOfficerHolder?: string | null } = {},
): Promise<SupportIssue> {
  const issue = await ctx.store.run((tx) => createIssue(tx, ctx, trader, input, routing));
  if (issue.urgent) await notifyIncidentResponse(issue);
  return issue;
}

async function createIssue(
  tx: SupportTx,
  ctx: SupportContext,
  trader: { uid: string; email: string | null },
  input: { chatId: string | null; category: unknown; summary: unknown },
  routing: { sophiaReply?: string | null; privacyOfficerHolder?: string | null } = {},
): Promise<SupportIssue> {
  const sophiaReply = routing.sophiaReply ?? null;
  if (!isIssueCategory(input.category)) throw new SupportTransitionError("pick a category");
  const summary = text(input.summary, 3);
  /*
   * CR-012: a privacy request is one whatever category was picked. A critical category stays (the
   * issue stays urgent, with its 4h acceptance deadline), but it is still a privacy request: it gets
   * receivedAt, the 30-day due date, the privacy flag and the Privacy Officer routing (F3).
   */
  const privacy = input.category === PRIVACY_REQUEST || isPrivacyRequest(summary);
  const category: IssueCategory = !isUrgentCategory(input.category) && privacy ? PRIVACY_REQUEST : input.category;
  const officer = privacy && isPrivacyOfficerRequest(summary);
  const now = ctx.now();
  // Read the counter first; all chat reads below must also precede the atomic writes.
  // Urgent issues bypass the cap and never increment the counter.
  const urgent = isUrgentCategory(category);
  const usageKey = issueUsageId(trader.uid, now);
  const usage = urgent ? null : await tx.get(C.usage, usageKey);
  const reserved = urgent ? null : reserveQuestion(usage?.count, SUPPORT_ISSUE_DAILY_LIMIT);
  if (reserved && !reserved.ok) throw new SupportIssueLimitReached();
  let chat: SupportChat | null = null;
  let messages: SupportDoc[] = [];
  let shared: SupportDoc[] = [];
  if (input.chatId) {
    const doc = await tx.get(C.chats, input.chatId);
    if (!doc || asChat(doc).uid !== trader.uid) throw new SupportNotFound();
    chat = asChat(doc);
    if (chat.issueId) throw new SupportTransitionError("this chat already has an issue");
    messages = await tx.where(C.messages, "chatId", chat.id);
    shared = await tx.where(C.sharedItems, "chatId", chat.id);
  }
  const id = ctx.newId();
  const issue: SupportIssue = {
    id,
    uid: trader.uid,
    traderMasked: maskEmail(trader.email),
    category,
    urgent,
    status: "recorded",
    summary,
    receivedAt: privacy ? now : null,
    privacyRequest: privacy,
    privacyDueAt: privacy ? addDays(now, PRIVACY_RESPONSE_DAYS) : null,
    privacyOfficer: officer,
    routedTo: officer ? (routing.privacyOfficerHolder ?? null) : null,
    chatId: chat?.id ?? null,
    ownerEmail: null,
    duplicateOf: null,
    evidence: null,
    kingApproval: null,
    waitingSince: null,
    resolvedAt: null,
    resolution: null,
    holdReason: null,
    holdStartedAt: null,
    holdPlacedBy: null,
    holdReviewedAt: null,
    createdAt: now,
    updatedAt: now,
    deadlineAt: deadlineFor(category, urgent, now),
  };
  if (reserved?.ok) tx.set(C.usage, { id: usageKey, uid: trader.uid, day: issueDay(now), count: reserved.next, expireAt: usageExpireAt(now) });
  tx.set(C.issues, asDoc(issue));
  if (chat) tx.set(C.chats, asDoc(setExpireAt({ ...chat, issueId: id, resolvedAt: null, updatedAt: now }, null)));
  for (const m of messages) tx.set(C.messages, setExpireAt({ ...m, issueId: id }, null));
  for (const s of shared) tx.set(C.sharedItems, setExpireAt({ ...s, issueId: id }, null));
  tx.set(C.messages, { id: ctx.newId(), uid: trader.uid, chatId: chat?.id ?? null, issueId: id, from: "trader", text: summary, articleId: null, createdAt: now });
  if (sophiaReply) tx.set(C.messages, { id: ctx.newId(), uid: trader.uid, chatId: chat?.id ?? null, issueId: id, from: "sophia", text: sophiaReply, articleId: null, createdAt: new Date(now.getTime() + 1) });
  tx.set(C.audit, { id: ctx.newId(), uid: trader.uid, issueId: id, actor: "trader", action: urgent ? (privacy ? "recorded (urgent: incident response; privacy request)" : "recorded (urgent: incident response)") : category === PRIVACY_REQUEST ? "recorded (privacy request: for a person)" : "recorded", from: null, to: "recorded", detail: category, at: now });
  return issue;
}

async function ownIssue(ctx: SupportContext, uid: string, issueId: string): Promise<void> {
  const issue = await ctx.store.run((tx) => tx.get(C.issues, issueId));
  if (!issue || issue.uid !== uid) throw new SupportNotFound();
}

export async function traderReplyToIssue(ctx: SupportContext, uid: string, issueId: string, message: unknown): Promise<SupportIssue> {
  const body = text(message);
  await ownIssue(ctx, uid, issueId);
  return changeIssue(ctx, issueId, (issue, now) => traderReply(issue, { kind: "trader", uid }, now), (tx, issue) => {
    tx.set(C.messages, asDoc(setExpireAt({ id: ctx.newId(), uid, chatId: issue.chatId, issueId, from: "trader", text: body, articleId: null, createdAt: ctx.now() }, issue.expireAt ?? null)));
  });
}

export async function traderReopenIssue(ctx: SupportContext, uid: string, issueId: string): Promise<SupportIssue> {
  await ownIssue(ctx, uid, issueId);
  return changeIssue(ctx, issueId, (issue, now) => reopen(issue, { kind: "trader", uid }, now));
}

/**
 * The trader shares ONE trade with support: a reference (its id) attached to this chat or issue.
 * The reference is stored under the trader's own uid, after an existence-only ownership check.
 */
export async function shareTrade(ctx: SupportContext, uid: string, target: { chatId?: string | null; issueId?: string | null }, tradeId: unknown, ownsTrade: (uid: string, tradeId: string) => Promise<boolean>): Promise<void> {
  if (typeof tradeId !== "string" || !TRADE_ID.test(tradeId)) throw new SupportTransitionError("not a trade reference");
  if (!(await ownsTrade(uid, tradeId))) throw new SupportNotFound();
  if (target.issueId) {
    await ownIssue(ctx, uid, target.issueId);
    const issueId = target.issueId;
    await changeIssue(ctx, issueId, null, (tx, issue) => {
      tx.set(C.sharedItems, asDoc(setExpireAt({ id: ctx.newId(), uid, chatId: issue.chatId, issueId, kind: "trade", itemId: tradeId, createdAt: ctx.now() }, issue.expireAt ?? null)));
    });
    return;
  }
  if (!target.chatId) throw new SupportTransitionError("share with a chat or an issue");
  const chatId = target.chatId;
  await ctx.store.run(async (tx) => {
    const doc = await tx.get(C.chats, chatId);
    if (!doc || asChat(doc).uid !== uid) throw new SupportNotFound();
    if (asChat(doc).resolvedAt) throw new SupportTransitionError("this chat has ended");
    tx.set(C.sharedItems, { id: ctx.newId(), uid, chatId, issueId: asChat(doc).issueId, kind: "trade", itemId: tradeId, createdAt: ctx.now() });
  });
}

/** What a trader may see of an issue. Built field by field: nothing internal can leak by default. */
export interface TraderIssue {
  id: string;
  category: string;
  status: string;
  statusLabel: string;
  summary: string;
  createdAt: Date;
  updatedAt: Date;
  resolved: boolean;
}

export function traderIssue(issue: SupportIssue, now: Date): TraderIssue {
  const d = deriveIssue(issue, now);
  return {
    id: d.id,
    category: d.category,
    status: d.status,
    statusLabel: d.resolution === AUTO_RESOLVED_REASON ? TRADER_AUTO_RESOLVED_LABEL : (TRADER_STATUS_LABEL[d.status] ?? d.status),
    summary: d.summary,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    resolved: isResolved(d, now),
  };
}

export interface TraderMessage {
  id: string;
  from: "trader" | "sophia" | "team";
  text: string;
  articleId: string | null;
  createdAt: Date;
}

const traderMessage = (m: SupportDoc): TraderMessage => ({
  id: m.id,
  from: m.from as TraderMessage["from"],
  text: String(m.text),
  articleId: (m.articleId as string | null) ?? null,
  createdAt: m.createdAt as Date,
});

const byTime = (a: { createdAt: Date }, b: { createdAt: Date }) => a.createdAt.getTime() - b.createdAt.getTime();

export async function listTraderIssues(ctx: SupportContext, uid: string): Promise<TraderIssue[]> {
  const docs = await ctx.store.run((tx) => tx.where(C.issues, "uid", uid));
  const now = ctx.now();
  const out: TraderIssue[] = [];
  for (const doc of docs) {
    const issue = asIssue(doc);
    if (issue.accountDeleted) continue;
    const settled = autoResolve(issue, now) ? await settleIssue(ctx, issue.id) : issue;
    out.push(traderIssue(settled, now));
  }
  return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export interface TraderIssueView {
  issue: TraderIssue;
  messages: TraderMessage[];
  shared: { id: string; kind: string; itemId: string }[];
}

export async function traderIssueView(ctx: SupportContext, uid: string, issueId: string): Promise<TraderIssueView> {
  await ownIssue(ctx, uid, issueId);
  const issue = await settleIssue(ctx, issueId);
  const { messages, shared } = await ctx.store.run(async (tx) => ({
    messages: await tx.where(C.messages, "issueId", issueId),
    shared: await tx.where(C.sharedItems, "issueId", issueId),
  }));
  return {
    issue: traderIssue(issue, ctx.now()),
    messages: messages.filter((m) => m.uid === uid).map(traderMessage).sort(byTime),
    shared: shared.filter((s) => s.uid === uid).map((s) => ({ id: s.id, kind: String(s.kind), itemId: String(s.itemId) })),
  };
}

export interface TraderChatView {
  id: string;
  ended: boolean;
  issueId: string | null;
  messages: TraderMessage[];
  shared: { id: string; kind: string; itemId: string }[];
}

export async function traderChatView(ctx: SupportContext, uid: string, chatId: string): Promise<TraderChatView> {
  return ctx.store.run(async (tx) => {
    const doc = await tx.get(C.chats, chatId);
    if (!doc || asChat(doc).uid !== uid) throw new SupportNotFound();
    const chat = asChat(doc);
    const messages = await tx.where(C.messages, "chatId", chatId);
    const shared = await tx.where(C.sharedItems, "chatId", chatId);
    return {
      id: chat.id,
      ended: chat.resolvedAt !== null,
      issueId: chat.issueId,
      messages: messages.filter((m) => m.uid === uid).map(traderMessage).sort(byTime),
      shared: shared.filter((s) => s.uid === uid).map((s) => ({ id: s.id, kind: String(s.kind), itemId: String(s.itemId) })),
    };
  });
}

/* ──────────────────────────────────────────────────────────────── admin ───── */

export interface QueueRow {
  id: string;
  trader: string;
  category: string;
  createdAt: Date;
  status: string;
  resolution: string | null;
  owner: string | null;
  nextAction: string;
  deadlineAt: Date;
  urgent: boolean;
  privacyRequest: boolean;
  privacyOfficer: boolean;
  routedTo: string | null;
  receivedAt: Date | null;
  overdue: boolean;
  resolved: boolean;
  onHold: boolean;
  holdDueForReview: boolean;
  /** Record and hold copy disagree (lib/support/deletion-log holdSync); null when no copies were given. */
  holdSync: HoldSync | null;
  holdOutOfSync: boolean;
  duplicateOf: string | null;
}

export interface Queue {
  /** False means hold copies could not be checked; comparison counts are then unknown (null). */
  holdsAvailable: boolean;
  nextCursor: string | null;
  /** Visible pins, also at the start of rows; empty on cursor pages. */
  pinnedRows: QueueRow[];
  rows: QueueRow[];
  counts: {
    total: number;
    open: number;
    urgentOpen: number;
    privacyOpen: number;
    overdue: number;
    onHold: number;
    holdsDueForReview: number;
    holdsOutOfSync: number | null;
    activeHoldCopiesWithoutRecord: number | null;
  };
}

export function queueRow(issue: SupportIssue, now: Date, holds?: ReadonlyMap<string, HoldCopy>): QueueRow {
  const d = deriveIssue(issue, now);
  const sync = holds ? holdSync(d, holds.get(d.id)) : null;
  return {
    id: d.id,
    trader: d.traderMasked,
    category: d.category,
    createdAt: d.createdAt,
    status: d.status,
    resolution: d.resolution,
    owner: d.ownerEmail ? maskEmail(d.ownerEmail) : null,
    nextAction: nextAction(d, now),
    deadlineAt: d.deadlineAt,
    urgent: d.urgent,
    privacyRequest: isPrivacyIssue(d),
    privacyOfficer: d.privacyOfficer === true,
    routedTo: d.routedTo ? maskEmail(d.routedTo) : null,
    receivedAt: d.receivedAt ?? null,
    overdue: isOverdue(d, now),
    resolved: isResolved(d, now),
    onHold: d.holdReason !== null,
    holdDueForReview: holdDueForReview(d, now),
    holdSync: sync,
    holdOutOfSync: sync !== null && sync !== "in sync",
    duplicateOf: d.duplicateOf,
  };
}

/** Whole-queue aggregates and hold comparisons; never inferred from the displayed records. */
async function queueCounts(ctx: SupportContext, now: Date, holds?: ReadonlyMap<string, HoldCopy>): Promise<Queue["counts"]> {
  const activeIds = new Set([...(holds ?? [])].filter(([, copy]) => holdCopyActive(copy)).map(([id]) => id));
  const [aggregates, { heldIds, existingCopyIds, holdsDueForReview }] = await Promise.all([
    ctx.store.issueCounts(now), ctx.store.issueHoldState([...activeIds], now),
  ]);
  const counts = { ...aggregates, onHold: heldIds.size, holdsDueForReview };
  if (!holds) return { ...counts, holdsOutOfSync: null, activeHoldCopiesWithoutRecord: null };
  return {
    ...counts,
    holdsOutOfSync: [...heldIds].filter((id) => !activeIds.has(id)).length + [...existingCopyIds].filter((id) => !heldIds.has(id)).length,
    activeHoldCopiesWithoutRecord: [...activeIds].filter((id) => !existingCopyIds.has(id)).length,
  };
}

/**
 * First page: up to 50 open urgent pins before the newest 50 records. Pins come from a bounded
 * stored-unresolved superset; derive/settle filters out 14-day auto-closures. No refill beyond 50.
 * The same pin ids are excluded on every page (raw page slots are not refilled). Overflow urgent
 * records remain pageable. Incident shows open urgent only; privacy/holds apply their existing
 * filters to pins and page alike. Pins take priority over hold mismatches within every view.
 * A read settles at most 50 pin candidates + 50 page records; cursor pages settle only page records.
 */
export async function listQueue(ctx: SupportContext, view: "all" | "incident" | "privacy" | "holds" = "all", holds?: ReadonlyMap<string, HoldCopy>, cursor?: string | null): Promise<Queue> {
  const now = ctx.now();
  const firstPage = !decodeIssueCursor(cursor);
  const [page, candidates] = await Promise.all([ctx.store.issuePage(cursor), ctx.store.urgentIssues()]);
  const settle = async (docs: SupportDoc[]) => {
    const issues: SupportIssue[] = [];
    for (const doc of docs) {
      const issue = asIssue(doc);
      issues.push(autoResolve(issue, now) ? await settleIssue(ctx, issue.id) : issue);
    }
    return issues.map((i) => queueRow(i, now, holds));
  };
  const candidateRows = firstPage ? await settle(candidates) : candidates.map((d) => queueRow(asIssue(d), now, holds));
  const pins = candidateRows.filter((r) => r.urgent && !r.resolved);
  const pinnedIds = new Set(pins.map((r) => r.id));
  const candidateIds = new Set(candidates.map((d) => d.id));
  const pageIds = new Set(page.issues.map((d) => d.id));
  const all = await settle(page.issues.filter((doc) => !pinnedIds.has(doc.id) && !(firstPage && candidateIds.has(doc.id))));
  const open = (r: QueueRow, flag: boolean) => Number(flag && !r.resolved);
  // Auto-closed candidates still belong in the normal list if they occupy this raw page.
  if (firstPage) all.push(...candidateRows.filter((r) => !pinnedIds.has(r.id) && pageIds.has(r.id)));
  const matchesView = (r: QueueRow) => view === "incident" ? r.urgent && !r.resolved
    : view === "privacy" ? r.privacyRequest && !r.resolved
    : view === "holds" ? r.onHold || r.holdOutOfSync : true;
  const pinnedRows = firstPage ? pins.filter(matchesView) : [];
  const rows = all.filter(matchesView).sort(
    (a, b) => Number(b.holdOutOfSync) - Number(a.holdOutOfSync) || open(b, b.urgent) - open(a, a.urgent) || open(b, b.privacyRequest) - open(a, a.privacyRequest) || Number(b.overdue) - Number(a.overdue) || a.createdAt.getTime() - b.createdAt.getTime(),
  );
  return { rows: [...pinnedRows, ...rows], pinnedRows, counts: await queueCounts(ctx, now, holds), nextCursor: page.nextCursor, holdsAvailable: holds !== undefined };
}

export interface AdminIssueView {
  issue: SupportIssue;
  holdCopy: HoldCopy | null;
  row: QueueRow;
  messages: SupportDoc[];
  notes: SupportDoc[];
  audit: SupportDoc[];
  shared: SupportDoc[];
}

export async function adminIssueView(ctx: SupportContext, issueId: string, holdCopy: HoldCopy | null = null, holdsAvailable = true): Promise<AdminIssueView> {
  const issue = await settleIssue(ctx, issueId);
  const data = await ctx.store.run(async (tx) => ({
    messages: await tx.where(C.messages, "issueId", issueId),
    notes: await tx.where(C.notes, "issueId", issueId),
    audit: await tx.where(C.audit, "issueId", issueId),
    shared: await tx.where(C.sharedItems, "issueId", issueId),
  }));
  const t = (d: SupportDoc, f: string) => (d[f] as Date).getTime();
  return {
    issue,
    holdCopy,
    row: queueRow(issue, ctx.now(), holdsAvailable ? new Map(holdCopy ? [[issueId, holdCopy]] : []) : undefined),
    messages: data.messages.sort((a, b) => t(a, "createdAt") - t(b, "createdAt")),
    notes: data.notes.sort((a, b) => t(a, "createdAt") - t(b, "createdAt")),
    audit: data.audit.sort((a, b) => t(a, "at") - t(b, "at")),
    shared: data.shared,
  };
}

type Admin = Extract<Actor, { kind: "admin" }>;

export type AdminOp =
  | { op: "accept" }
  | { op: "reassign"; toEmail: string }
  | { op: "reply"; message: unknown; waitForTrader: boolean }
  | { op: "handOff"; evidence: unknown }
  | { op: "markFixed"; kingApproved: boolean; reference: unknown }
  | { op: "reopen" }
  | { op: "linkDuplicate"; otherId: unknown }
  | { op: "note"; text: unknown }
  | { op: "markHoldReviewed" };

/**
 * Every admin change except placing and lifting a hold, which also write the hold copy in the
 * deletion-log database (placeIssueHold, liftIssueHold, reapplyIssueHold, liftOutOfSyncHold).
 * The caller has already checked the role.
 */
export async function applyAdminOp(ctx: SupportContext, admin: Admin, issueId: string, op: AdminOp): Promise<SupportIssue> {
  if (admin?.kind !== "admin") throw new SupportTransitionError("only a support admin can do this");
  switch (op.op) {
    case "accept":
      return changeIssue(ctx, issueId, (i, now) => accept(i, admin, now));
    case "reassign":
      return changeIssue(ctx, issueId, (i, now) => reassign(i, admin, op.toEmail.trim().toLowerCase(), now));
    case "reply": {
      const body = text(op.message);
      return changeIssue(ctx, issueId, (i, now) => teamReply(i, admin, op.waitForTrader, now), (tx, issue) => {
        tx.set(C.messages, asDoc(setExpireAt({ id: ctx.newId(), uid: issue.uid, chatId: issue.chatId, issueId, from: "team", text: body, articleId: null, createdAt: ctx.now() }, issue.expireAt ?? null)));
      });
    }
    case "handOff":
      return changeIssue(ctx, issueId, (i, now) => handOffToEngineering(i, admin, text(op.evidence), now));
    case "markFixed":
      return changeIssue(ctx, issueId, (i, now) => markFixed(i, admin, { kingApproved: op.kingApproved, reference: typeof op.reference === "string" ? op.reference : "" }, now));
    case "reopen":
      return changeIssue(ctx, issueId, (i, now) => reopen(i, admin, now));
    case "linkDuplicate": {
      if (typeof op.otherId !== "string" || !op.otherId.trim()) throw new SupportTransitionError("name the other issue");
      const otherId = op.otherId.trim();
      const other = await ctx.store.run((tx) => tx.get(C.issues, otherId));
      if (!other) throw new SupportNotFound();
      return changeIssue(ctx, issueId, (i, now) => linkDuplicate(i, admin, otherId, now));
    }
    case "note": {
      const body = text(op.text);
      return changeIssue(ctx, issueId, (i, now) => noteAdded(i, admin, now), (tx, issue) => {
        tx.set(C.notes, asDoc(setExpireAt({ id: ctx.newId(), uid: issue.uid, issueId, author: admin.email, text: body, createdAt: ctx.now() }, issue.expireAt ?? null)));
      });
    }
    case "markHoldReviewed":
      return changeIssue(ctx, issueId, (i, now) => markHoldReviewed(i, admin, now));
  }
}

/**
 * Placing a hold: the hold copy is written FIRST (deletion-log `holds/{id}`), then the record. If
 * the record write fails, the new copy is undone (removed, or the earlier lifted copy put back, so
 * the history of an older lifted hold is not lost) and the error is rethrown.
 */
export async function placeIssueHold(ctx: SupportContext, log: TombstoneLog, admin: Admin, issueId: string, reason: unknown): Promise<SupportIssue> {
  if (admin?.kind !== "admin") throw new SupportTransitionError("only a support admin can do this");
  if (!isHoldReason(reason)) throw new SupportBadRequest("hold reason must be one of legal_requirement, chargeback, refund_dispute, suspected_fraud");
  const current = await ctx.store.run((tx) => tx.get(C.issues, issueId));
  if (!current) throw new SupportNotFound();
  if (asIssue(current).holdReason) throw new SupportTransitionError("already on hold");
  const previous = await log.getHold(issueId);
  if (holdCopyActive(previous)) throw new SupportTransitionError("hold out of sync: a hold copy is already active; use re-apply hold");
  const startedAt = ctx.now();
  await log.putHold(issueId, { kind: "supportIssue", holdReason: reason, holdStartedAt: startedAt, liftedAt: null });
  try {
    return await changeIssue(ctx, issueId, (i) => placeHold(i, admin, reason, startedAt));
  } catch (error) {
    if (previous) await log.putHold(issueId, previous);
    else await log.deleteHold(issueId);
    throw error;
  }
}

/**
 * Lifting a hold: the record is updated FIRST, then liftedAt is set on the hold copy. On a live
 * account expireAt is recomputed from the issue's state now. On an issue kept through its trader's
 * account deletion (accountDeleted) it is deleted now, with all its child records, after a
 * supportIssue tombstone is written (tombstone first, so a failed write deletes nothing; the
 * deletion itself is idempotent). No TTL recompute in that case.
 */
export async function liftIssueHold(ctx: SupportContext, log: TombstoneLog, admin: Admin, issueId: string): Promise<{ deleted: boolean }> {
  if (admin?.kind !== "admin") throw new SupportTransitionError("only a support admin can do this");
  const current = await ctx.store.run((tx) => tx.get(C.issues, issueId));
  if (!current) throw new SupportNotFound();
  if (!asIssue(current).accountDeleted) {
    await changeIssue(ctx, issueId, (i, now) => liftHold(i, admin, now));
    await log.liftHold(issueId, ctx.now());
    return { deleted: false };
  }
  if (!asIssue(current).holdReason) throw new SupportTransitionError("not on hold");
  await deleteHeldDeletedIssue(ctx, log, issueId);
  await log.liftHold(issueId, ctx.now());
  return { deleted: true };
}

/** An issue kept only by a hold on a deleted account, once nothing holds it: tombstone, then delete. */
async function deleteHeldDeletedIssue(ctx: SupportContext, log: TombstoneLog, issueId: string): Promise<number> {
  await log.write(issueTombstone(issueId, ctx.now()));
  return deleteIssueAndChildren(ctx, issueId);
}

async function loadHoldState(ctx: SupportContext, log: TombstoneLog, issueId: string) {
  const current = await ctx.store.run((tx) => tx.get(C.issues, issueId));
  if (!current) throw new SupportNotFound();
  const issue = asIssue(current);
  const copy = await log.getHold(issueId);
  return { issue, copy, sync: holdSync(issue, copy) };
}

/**
 * "Hold out of sync" → re-apply hold: both sides end up held. Copy active but record not held:
 * the hold goes back on the record from the copy. Record held but no active copy: the copy is
 * written again from the record. One audit entry either way.
 */
export async function reapplyIssueHold(ctx: SupportContext, log: TombstoneLog, admin: Admin, issueId: string): Promise<SupportIssue> {
  if (admin?.kind !== "admin") throw new SupportTransitionError("only a support admin can do this");
  const { issue, copy, sync } = await loadHoldState(ctx, log, issueId);
  if (sync === "in sync") throw new SupportTransitionError("hold is in sync");
  if (sync === "copy active, record not held") {
    const active = copy as HoldCopy;
    return changeIssue(ctx, issueId, (i, now) => holdFromCopy(i, admin, active, now, "hold out of sync: record re-held from hold copy"));
  }
  if (!isHoldReason(issue.holdReason) || !(issue.holdStartedAt instanceof Date)) throw new SupportTransitionError("record hold is incomplete");
  await log.putHold(issueId, { kind: "supportIssue", holdReason: issue.holdReason, holdStartedAt: issue.holdStartedAt, liftedAt: null });
  return changeIssue(ctx, issueId, (i, now) => holdCopyRepaired(i, admin, "re-apply hold", "hold out of sync: hold copy re-written from record", now));
}

/**
 * "Hold out of sync" → lift hold: both sides end up not held. Record held but no active copy: the
 * record's hold is lifted as usual (liftIssueHold: record first; deletes it if its account was
 * deleted). Copy active but record not held: an audit entry on the record, then liftedAt on the
 * copy; a record kept for a deleted account is deleted with a tombstone.
 */
export async function liftOutOfSyncHold(ctx: SupportContext, log: TombstoneLog, admin: Admin, issueId: string): Promise<{ deleted: boolean }> {
  if (admin?.kind !== "admin") throw new SupportTransitionError("only a support admin can do this");
  const { issue, sync } = await loadHoldState(ctx, log, issueId);
  if (sync === "in sync") throw new SupportTransitionError("hold is in sync");
  if (sync === "record held, no active copy") return liftIssueHold(ctx, log, admin, issueId);
  await changeIssue(ctx, issueId, (i, now) => holdCopyRepaired(i, admin, "lift hold", "hold out of sync: hold copy lifted to match record", now));
  if (issue.accountDeleted) await deleteHeldDeletedIssue(ctx, log, issueId);
  await log.liftHold(issueId, ctx.now());
  return { deleted: issue.accountDeleted === true };
}

/**
 * After a restore, on a LIVE account (lib/deletion/redelete): the hold copy wins over the restored
 * record. Active copy, record not held → the hold goes back on (expireAt cleared on the record and
 * its children). Lifted copy, record still held → the hold comes off (expireAt recomputed).
 * Audit entries by "system". Returns what it did (or would do, in a dry run).
 */
export async function restoreHoldFromCopy(ctx: SupportContext, issueId: string, copy: HoldCopy, { dryRun }: { dryRun: boolean }): Promise<"reapplied" | "lifted" | null> {
  const doc = await ctx.store.run((tx) => tx.get(C.issues, issueId));
  if (!doc) return null;
  const sync = holdSync(asIssue(doc), copy);
  if (sync === "in sync") return null;
  const outcome = sync === "copy active, record not held" ? "reapplied" : "lifted";
  if (dryRun) return outcome;
  const system = { kind: "system" as const };
  await changeIssue(ctx, issueId, (i, now) => (outcome === "reapplied" ? holdFromCopy(i, system, copy, now, "restore: hold copy is active") : holdLiftedByCopy(i, system, now)));
  return outcome;
}

/** Removes one issue and every record that carries its id. Idempotent. */
export async function deleteIssueAndChildren(ctx: SupportContext, issueId: string): Promise<number> {
  return ctx.store.run(async (tx) => {
    const issue = await tx.get(C.issues, issueId);
    const children: [string, SupportDoc[]][] = [];
    for (const collection of ISSUE_CHILD_COLLECTIONS) children.push([collection, await tx.where(collection, "issueId", issueId)]);
    let count = 0;
    if (issue) {
      tx.delete(C.issues, issueId);
      count += 1;
    }
    for (const [collection, docs] of children) {
      for (const doc of docs) {
        tx.delete(collection as never, doc.id);
        count += 1;
      }
    }
    return count;
  });
}
