/**
 * SUP-001: Sophia's operations, over a SupportStore. The server actions call these after their
 * own session or admin check; nothing here trusts a uid or a role from the request.
 *
 * Isolation rules this file holds to (tests/support-*):
 * - It never reads a trade, journal or any Coach record. A shared trade is stored as a reference
 *   (kind + id) under the trader's own uid, and nothing here dereferences it.
 * - Trader views are built field by field from the record (traderIssue); internal notes, the audit
 *   trail, the owner, evidence and any hold are never part of them.
 * - Every write that changes an issue's expireAt writes the same expireAt on every child in the
 *   same commit (syncChildren).
 */
import { answerQuestion, articleAnswer, isPrivacyOfficerRequest, isPrivacyRequest, type SophiaAnswer } from "./answer.ts";
import { buildSophiaPrompt, type SophiaPrompt } from "./prompt.ts";
import { approvedArticles, type KbArticle } from "./kb.ts";
import { TRADER_AUTO_RESOLVED_LABEL, TRADER_STATUS_LABEL } from "./copy.ts";
import { issueTombstone, type TombstoneLog } from "./deletion-log.ts";
import { notifyIncidentResponse } from "./incident.ts";
import {
  accept,
  addDays,
  autoResolve,
  deadlineFor,
  deriveIssue,
  handOffToEngineering,
  holdDueForReview,
  isOverdue,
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
  SupportTransitionError,
} from "./lifecycle.ts";
import { maskEmail } from "./mask.ts";
import {
  AUTO_RESOLVED_REASON,
  ISSUE_CHILD_COLLECTIONS,
  PRIVACY_REQUEST,
  RESOLVED_RETENTION_DAYS,
  SUPPORT_COLLECTIONS as C,
  isIssueCategory,
  isUrgentCategory,
  type Actor,
  type IssueCategory,
  type SupportChat,
  type SupportIssue,
} from "./model.ts";
import { reserveQuestion, sophiaDay, usageExpireAt, usageId, SOPHIA_DAILY_LIMIT } from "./rate-limit.ts";
import type { SupportContext, SupportDoc, SupportTx } from "./store.ts";

export class SupportNotFound extends Error {
  readonly status = 404;
  constructor() {
    super("not found");
    this.name = "SupportNotFound";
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
  /** The Privacy Officer role holder from config (lib/support/admin-config privacyOfficer), or null. */
  privacyOfficer?: string | null;
}

/**
 * One question to Sophia. Decided in this order, before any model call:
 * a privacy request or complaint becomes a privacy_request issue for a person (never counted
 * against the limit, never answered by Sophia); then Sophia's own daily limit; then the answer
 * from approved articles only. The model is called only when an approved article matched.
 */
export async function askSophia(ctx: SupportContext, trader: { uid: string; email: string | null }, input: { chatId: string | null; question: unknown }, options: AskOptions = {}): Promise<AskResult> {
  const uid = trader.uid;
  const question = text(input.question);
  const answer = answerQuestion(question, options.articles ?? approvedArticles());
  if (answer.kind === "privacy") {
    const issue = await talkToPerson(
      ctx,
      trader,
      { chatId: input.chatId, category: PRIVACY_REQUEST, summary: question },
      { sophiaReply: answer.text, privacyOfficerHolder: options.privacyOfficer ?? null },
    );
    return { chatId: issue.chatId, issueId: issue.id, answer, limited: false };
  }
  const reserved = await ctx.store.run(async (tx) => {
    const now = ctx.now();
    const usageKey = usageId(uid, now);
    const usage = await tx.get(C.usage, usageKey);
    if (input.chatId) {
      const doc = await tx.get(C.chats, input.chatId);
      if (!doc || asChat(doc).uid !== uid) throw new SupportNotFound();
      if (asChat(doc).resolvedAt || asChat(doc).issueId) throw new SupportTransitionError("this chat has ended");
    }
    const next = reserveQuestion(usage?.count, options.limit ?? SOPHIA_DAILY_LIMIT);
    if (!next.ok) return false;
    tx.set(C.usage, { id: usageKey, uid, day: sophiaDay(now), count: next.next, expireAt: usageExpireAt(now) });
    return true;
  });
  if (!reserved) return { chatId: input.chatId, issueId: null, answer: null, limited: true };

  let reply = answer.text;
  if (answer.kind === "article" && options.rephrase) {
    const reworded = await options.rephrase(buildSophiaPrompt(question, answer.article)).catch(() => null);
    if (reworded) reply = articleAnswer(reworded, answer.article);
  }
  const chatId = await ctx.store.run(async (tx) => {
    const now = ctx.now();
    const existing = input.chatId ? await tx.get(C.chats, input.chatId) : null;
    if (input.chatId && (!existing || asChat(existing).uid !== uid)) throw new SupportNotFound();
    const id = existing?.id ?? ctx.newId();
    tx.set(C.chats, asDoc({ ...(existing ?? { id, uid, issueId: null, createdAt: now, resolvedAt: null }), updatedAt: now }));
    tx.set(C.messages, { id: ctx.newId(), uid, chatId: id, issueId: null, from: "trader", text: question, articleId: null, createdAt: now });
    tx.set(C.messages, { id: ctx.newId(), uid, chatId: id, issueId: null, from: "sophia", text: reply, articleId: answer.articleId, createdAt: new Date(now.getTime() + 1) });
    return id;
  });
  return { chatId, issueId: null, answer: { ...answer, text: reply } as SophiaAnswer, limited: false };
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
  const sophiaReply = routing.sophiaReply ?? null;
  if (!isIssueCategory(input.category)) throw new SupportTransitionError("pick a category");
  const summary = text(input.summary, 3);
  /* CR-012: a privacy request is one whatever category was picked, unless that category is critical. */
  const category: IssueCategory = !isUrgentCategory(input.category) && isPrivacyRequest(summary) ? PRIVACY_REQUEST : input.category;
  const officer = category === PRIVACY_REQUEST && isPrivacyOfficerRequest(summary);
  const issue = await ctx.store.run(async (tx) => {
    const now = ctx.now();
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
    const urgent = isUrgentCategory(category);
    const id = ctx.newId();
    const issue: SupportIssue = {
      id,
      uid: trader.uid,
      traderMasked: maskEmail(trader.email),
      category,
      urgent,
      status: "recorded",
      summary,
      receivedAt: category === PRIVACY_REQUEST ? now : null,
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
    tx.set(C.issues, asDoc(issue));
    if (chat) tx.set(C.chats, asDoc(setExpireAt({ ...chat, issueId: id, resolvedAt: null, updatedAt: now }, null)));
    for (const m of messages) tx.set(C.messages, setExpireAt({ ...m, issueId: id }, null));
    for (const s of shared) tx.set(C.sharedItems, setExpireAt({ ...s, issueId: id }, null));
    tx.set(C.messages, { id: ctx.newId(), uid: trader.uid, chatId: chat?.id ?? null, issueId: id, from: "trader", text: summary, articleId: null, createdAt: now });
    if (sophiaReply) tx.set(C.messages, { id: ctx.newId(), uid: trader.uid, chatId: chat?.id ?? null, issueId: id, from: "sophia", text: sophiaReply, articleId: null, createdAt: new Date(now.getTime() + 1) });
    tx.set(C.audit, { id: ctx.newId(), uid: trader.uid, issueId: id, actor: "trader", action: urgent ? "recorded (urgent: incident response)" : category === PRIVACY_REQUEST ? "recorded (privacy request: for a person)" : "recorded", from: null, to: "recorded", detail: category, at: now });
    return issue;
  });
  if (issue.urgent) await notifyIncidentResponse(issue);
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
 * The reference is stored under the trader's own uid; support code never reads the trade itself.
 */
export async function shareTrade(ctx: SupportContext, uid: string, target: { chatId?: string | null; issueId?: string | null }, tradeId: unknown): Promise<void> {
  if (typeof tradeId !== "string" || !TRADE_ID.test(tradeId)) throw new SupportTransitionError("not a trade reference");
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
  duplicateOf: string | null;
}

export interface Queue {
  rows: QueueRow[];
  counts: { total: number; open: number; urgentOpen: number; privacyOpen: number; overdue: number; onHold: number; holdsDueForReview: number; byStatus: Record<string, number> };
}

export function queueRow(issue: SupportIssue, now: Date): QueueRow {
  const d = deriveIssue(issue, now);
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
    privacyRequest: d.category === PRIVACY_REQUEST,
    privacyOfficer: d.privacyOfficer === true,
    routedTo: d.routedTo ? maskEmail(d.routedTo) : null,
    receivedAt: d.receivedAt ?? null,
    overdue: isOverdue(d, now),
    resolved: isResolved(d, now),
    onHold: d.holdReason !== null,
    holdDueForReview: holdDueForReview(d, now),
    duplicateOf: d.duplicateOf,
  };
}

/** Counts come from the records themselves, nothing else. */
export function queueCounts(rows: readonly QueueRow[]): Queue["counts"] {
  const byStatus: Record<string, number> = {};
  for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  return {
    total: rows.length,
    open: rows.filter((r) => !r.resolved).length,
    urgentOpen: rows.filter((r) => r.urgent && !r.resolved).length,
    privacyOpen: rows.filter((r) => r.privacyRequest && !r.resolved).length,
    overdue: rows.filter((r) => r.overdue).length,
    onHold: rows.filter((r) => r.onHold).length,
    holdsDueForReview: rows.filter((r) => r.holdDueForReview).length,
    byStatus,
  };
}

/**
 * The dashboard queue: urgent first, then privacy requests, then overdue, then oldest.
 * `view: "incident"` is the Incident Response queue; `view: "privacy"` the open privacy requests.
 */
export async function listQueue(ctx: SupportContext, view: "all" | "incident" | "privacy" = "all"): Promise<Queue> {
  const now = ctx.now();
  const issues: SupportIssue[] = [];
  for (const doc of await ctx.store.allIssues()) {
    const issue = asIssue(doc);
    issues.push(autoResolve(issue, now) ? await settleIssue(ctx, issue.id) : issue);
  }
  const all = issues.map((i) => queueRow(i, now));
  const open = (r: QueueRow, flag: boolean) => Number(flag && !r.resolved);
  const shown = view === "incident" ? all.filter((r) => r.urgent && !r.resolved) : view === "privacy" ? all.filter((r) => r.privacyRequest && !r.resolved) : all;
  const rows = shown.sort(
    (a, b) => open(b, b.urgent) - open(a, a.urgent) || open(b, b.privacyRequest) - open(a, a.privacyRequest) || Number(b.overdue) - Number(a.overdue) || a.createdAt.getTime() - b.createdAt.getTime(),
  );
  return { rows, counts: queueCounts(all) };
}

export interface AdminIssueView {
  issue: SupportIssue;
  row: QueueRow;
  messages: SupportDoc[];
  notes: SupportDoc[];
  audit: SupportDoc[];
  shared: SupportDoc[];
}

export async function adminIssueView(ctx: SupportContext, issueId: string): Promise<AdminIssueView> {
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
    row: queueRow(issue, ctx.now()),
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
  | { op: "placeHold"; reason: unknown }
  | { op: "markHoldReviewed" };

/** Every admin change except lifting a hold (liftIssueHold). The caller has already checked the role. */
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
    case "placeHold":
      return changeIssue(ctx, issueId, (i, now) => placeHold(i, admin, op.reason, now));
    case "markHoldReviewed":
      return changeIssue(ctx, issueId, (i, now) => markHoldReviewed(i, admin, now));
  }
}

/**
 * Lifting a hold. On a live account: expireAt is recomputed from the issue's state now. On an
 * issue kept through its trader's account deletion (accountDeleted): it is deleted now, with all
 * its child records, after a supportIssue tombstone is written (tombstone first, so a failed write
 * deletes nothing; the deletion itself is idempotent). No TTL recompute in that case.
 */
export async function liftIssueHold(ctx: SupportContext, log: TombstoneLog, admin: Admin, issueId: string): Promise<{ deleted: boolean }> {
  if (admin?.kind !== "admin") throw new SupportTransitionError("only a support admin can do this");
  const current = await ctx.store.run((tx) => tx.get(C.issues, issueId));
  if (!current) throw new SupportNotFound();
  if (!asIssue(current).accountDeleted) {
    await changeIssue(ctx, issueId, (i, now) => liftHold(i, admin, now));
    return { deleted: false };
  }
  if (!asIssue(current).holdReason) throw new SupportTransitionError("not on hold");
  await log.write(issueTombstone(issueId, ctx.now()));
  await deleteIssueAndChildren(ctx, issueId);
  return { deleted: true };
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
