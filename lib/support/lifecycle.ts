/**
 * SUP-001: issue lifecycle rules, pure. The server actions apply these and nothing else, so every
 * status change goes through one checked path.
 *
 * Retention (Firestore TTL on `expireAt`, King to enable per collection at push time):
 * - resolved (fixed, or closed after 14 days without a trader reply): expireAt = resolvedAt + 30d
 * - waiting on trader, not yet resolved: expireAt is pre-set to waitingSince + 14d + 30d, so the
 *   record is deleted on time even if nobody ever opens it again (there is no scheduler)
 * - anything else, or any record under a legal/dispute hold: no expireAt
 * expectedExpireAt is the single place that rule lives.
 */
import {
  AUTO_RESOLVE_DAYS,
  AUTO_RESOLVED_REASON,
  DAY_MS,
  FIXED_REASON,
  HOLD_REVIEW_DAYS,
  NORMAL_RESPONSE_HOURS,
  PRIVACY_REQUEST,
  PRIVACY_RESPONSE_DAYS,
  RESOLVED_RETENTION_DAYS,
  URGENT_RESPONSE_HOURS,
  actorLabel,
  isHoldReason,
  type Actor,
  type HoldReason,
  type IssueStatus,
  type SupportIssue,
} from "./model.ts";

export class SupportTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupportTransitionError";
  }
}

export const addDays = (at: Date, days: number): Date => new Date(at.getTime() + days * DAY_MS);

/** When an issue is resolved, as of `now`: stored, or derived from 14 days waiting on the trader. */
export function resolvedAtOf(issue: SupportIssue, now: Date): Date | null {
  if (issue.resolvedAt) return issue.resolvedAt;
  if (issue.status === "waiting on trader" && issue.waitingSince) {
    const due = addDays(issue.waitingSince, AUTO_RESOLVE_DAYS);
    if (now.getTime() >= due.getTime()) return due;
  }
  return null;
}

export function isResolved(issue: SupportIssue, now: Date): boolean {
  return resolvedAtOf(issue, now) !== null;
}

/** The issue as of `now`: past 14 days waiting, it reads as closed (no reply in 14 days) even before write-back. */
export function deriveIssue(issue: SupportIssue, now: Date): SupportIssue {
  if (issue.resolvedAt) return issue;
  const resolvedAt = resolvedAtOf(issue, now);
  if (!resolvedAt) return issue;
  return withExpireAt({ ...issue, resolvedAt, resolution: AUTO_RESOLVED_REASON });
}

/** The one retention rule. null means the field must be absent. */
export function expectedExpireAt(issue: Pick<SupportIssue, "holdReason" | "resolvedAt" | "status" | "waitingSince">): Date | null {
  if (issue.holdReason) return null;
  if (issue.resolvedAt) return addDays(issue.resolvedAt, RESOLVED_RETENTION_DAYS);
  if (issue.status === "waiting on trader" && issue.waitingSince) return addDays(issue.waitingSince, AUTO_RESOLVE_DAYS + RESOLVED_RETENTION_DAYS);
  return null;
}

/** A copy of `record` whose expireAt is `at`, with the field removed (not null) when `at` is null. */
export function setExpireAt<T extends object>(record: T, at: Date | null): T {
  const { expireAt: _old, ...rest } = record as T & { expireAt?: Date };
  void _old;
  return (at ? { ...rest, expireAt: at } : rest) as T;
}

export function withExpireAt(issue: SupportIssue): SupportIssue {
  return setExpireAt(issue, expectedExpireAt(issue));
}

/** Privacy requests: receivedAt + 30 days. Otherwise the (placeholder) response hours. */
export function deadlineFor(category: string, urgent: boolean, createdAt: Date): Date {
  if (category === PRIVACY_REQUEST) return addDays(createdAt, PRIVACY_RESPONSE_DAYS);
  return new Date(createdAt.getTime() + (urgent ? URGENT_RESPONSE_HOURS : NORMAL_RESPONSE_HOURS) * 3_600_000);
}

/**
 * A missed deadline. Privacy requests: still unresolved after their 30-day due date. Every other
 * issue: not yet accepted (no owner) by its 4h / 48h acceptance deadline.
 */
export function isOverdue(issue: SupportIssue, now: Date): boolean {
  if (isResolved(issue, now)) return false;
  /* An urgent privacy request has both deadlines: 4h to accept, 30 days to answer (F3). */
  if (issue.privacyDueAt instanceof Date && now.getTime() > issue.privacyDueAt.getTime()) return true;
  if (now.getTime() <= issue.deadlineAt.getTime()) return false;
  return issue.category === PRIVACY_REQUEST || !issue.ownerEmail;
}

/** CR-012: a privacy request, whether its category is privacy_request or a critical one (F3). */
export function isPrivacyIssue(issue: SupportIssue): boolean {
  return issue.category === PRIVACY_REQUEST || issue.privacyRequest === true;
}

/** What the team does next, derived from the record (never stored). */
export function nextAction(issue: SupportIssue, now: Date): string {
  const derived = deriveIssue(issue, now);
  if (derived.resolution === AUTO_RESOLVED_REASON) return "None (closed: no reply in 14 days)";
  switch (derived.status) {
    case "recorded":
    case "reopened":
      return "Accept";
    case "team on it":
      return "Reply to the trader or hand off";
    case "waiting on trader":
      return "Wait for the trader's reply";
    case "waiting on engineering":
      return "Engineering fix, then King's approval";
    case "fixed":
      return "None";
  }
}

/** One audit line: who, when, what, from, to. */
export interface AuditDraft {
  actor: string;
  action: string;
  from: string | null;
  to: string | null;
  detail: string | null;
  at: Date;
}

export interface Change {
  issue: SupportIssue;
  audit: AuditDraft[];
}

function audit(actor: Actor, action: string, at: Date, from: string | null, to: string | null, detail: string | null = null): AuditDraft {
  return { actor: actorLabel(actor), action, from, to, detail, at };
}

function requireStatus(issue: SupportIssue, allowed: readonly IssueStatus[], action: string): void {
  if (!allowed.includes(issue.status)) throw new SupportTransitionError(`${action} is not allowed from "${issue.status}"`);
}

function requireUnresolved(issue: SupportIssue, now: Date, action: string): void {
  if (isResolved(issue, now)) throw new SupportTransitionError(`${action} is not allowed on a resolved issue; reopen it first`);
}

function requireAdmin(actor: Actor): asserts actor is Extract<Actor, { kind: "admin" }> {
  if (actor.kind !== "admin") throw new SupportTransitionError("only a support admin can do this");
}

/** Moving to `status`, clearing the waiting clock when leaving "waiting on trader". */
function move(issue: SupportIssue, status: IssueStatus, now: Date, extra: Partial<SupportIssue> = {}): SupportIssue {
  const waitingSince = status === "waiting on trader" ? now : null;
  return withExpireAt({ ...issue, ...extra, status, waitingSince, updatedAt: now });
}

/**
 * The lazy write-back for auto-resolution: on the first read past day 14, record resolvedAt =
 * waitingSince + 14d with the no-reply closing reason and one audit line by "system". Status stays
 * "waiting on trader" (no seventh status). null when there is nothing to write.
 */
export function autoResolve(issue: SupportIssue, now: Date): Change | null {
  if (issue.resolvedAt) return null;
  const derived = deriveIssue(issue, now);
  if (!derived.resolvedAt) return null;
  return {
    issue: { ...derived, updatedAt: now },
    audit: [audit({ kind: "system" }, "closed (no reply in 14 days)", now, issue.status, issue.status, AUTO_RESOLVED_REASON)],
  };
}

/** "team on it" only by a team member accepting it; the owner is the one who accepted. */
export function accept(issue: SupportIssue, actor: Actor, now: Date): Change {
  requireAdmin(actor);
  requireUnresolved(issue, now, "accept");
  requireStatus(issue, ["recorded", "reopened", "waiting on trader", "waiting on engineering"], "accept");
  return {
    issue: move(issue, "team on it", now, { ownerEmail: actor.email }),
    audit: [audit(actor, "accept", now, issue.status, "team on it", `owner ${actor.email}`)],
  };
}

export function reassign(issue: SupportIssue, actor: Actor, toEmail: string, now: Date): Change {
  requireAdmin(actor);
  requireUnresolved(issue, now, "reassign");
  if (!issue.ownerEmail) throw new SupportTransitionError("accept the issue before reassigning it");
  if (toEmail === issue.ownerEmail) throw new SupportTransitionError("already owned by that team member");
  return {
    issue: { ...issue, ownerEmail: toEmail, updatedAt: now },
    audit: [audit(actor, "reassign", now, issue.ownerEmail, toEmail)],
  };
}

/** A team reply to the trader; optionally waiting on the trader, which starts the 14-day clock. */
export function teamReply(issue: SupportIssue, actor: Actor, waitForTrader: boolean, now: Date): Change {
  requireAdmin(actor);
  requireUnresolved(issue, now, "reply");
  requireStatus(issue, ["team on it", "waiting on trader", "waiting on engineering"], "reply");
  if (!waitForTrader) return { issue: { ...issue, updatedAt: now }, audit: [audit(actor, "reply", now, issue.status, issue.status)] };
  return {
    issue: move(issue, "waiting on trader", now),
    audit: [audit(actor, "reply and wait for trader", now, issue.status, "waiting on trader")],
  };
}

/**
 * The trader replies. Before day 14 a waiting issue goes back to the team and the clock and
 * expireAt clear; after it has resolved (fixed or closed for no reply) a reply reopens it.
 */
export function traderReply(issue: SupportIssue, actor: Actor, now: Date): Change {
  if (actor.kind !== "trader" || actor.uid !== issue.uid) throw new SupportTransitionError("only the issue's own trader can reply");
  if (isResolved(issue, now)) return reopen(issue, actor, now);
  if (issue.status === "waiting on trader") {
    const to: IssueStatus = issue.ownerEmail ? "team on it" : "recorded";
    return { issue: move(issue, to, now), audit: [audit(actor, "trader reply", now, issue.status, to)] };
  }
  return { issue: { ...issue, updatedAt: now }, audit: [audit(actor, "trader reply", now, issue.status, issue.status)] };
}

export function handOffToEngineering(issue: SupportIssue, actor: Actor, evidence: string, now: Date): Change {
  requireAdmin(actor);
  requireUnresolved(issue, now, "hand off");
  requireStatus(issue, ["team on it"], "hand off");
  const text = evidence.trim();
  if (text.length < 10) throw new SupportTransitionError("hand-off needs evidence");
  return {
    issue: move(issue, "waiting on engineering", now, { evidence: text }),
    audit: [audit(actor, "hand off to engineering", now, issue.status, "waiting on engineering", text)],
  };
}

/**
 * "fixed" only once King has approved the fix: the admin records that approval explicitly
 * (confirmation plus where King approved). Never set by the system.
 */
export function markFixed(issue: SupportIssue, actor: Actor, approval: { kingApproved: boolean; reference: string }, now: Date): Change {
  requireAdmin(actor);
  requireUnresolved(issue, now, "mark fixed");
  requireStatus(issue, ["team on it", "waiting on engineering"], "mark fixed");
  const reference = approval.reference.trim();
  if (approval.kingApproved !== true || reference.length < 3) throw new SupportTransitionError("fixed needs King's approval recorded");
  const kingApproval = { recordedBy: actor.email, recordedAt: now, reference };
  return {
    issue: withExpireAt({ ...issue, status: "fixed", waitingSince: null, resolvedAt: now, resolution: FIXED_REASON, kingApproval, updatedAt: now }),
    audit: [audit(actor, "mark fixed (King approved)", now, issue.status, "fixed", reference)],
  };
}

/** Reopen: from fixed, or from closed for no reply. Clears the resolution and expireAt. */
export function reopen(issue: SupportIssue, actor: Actor, now: Date): Change {
  if (actor.kind === "system") throw new SupportTransitionError("the system never reopens an issue");
  if (actor.kind === "trader" && actor.uid !== issue.uid) throw new SupportTransitionError("only the issue's own trader can reopen it");
  if (!isResolved(issue, now)) throw new SupportTransitionError("only a resolved issue can be reopened");
  const from = issue.status;
  return {
    issue: move(issue, "reopened", now, { resolvedAt: null, resolution: null, kingApproval: null }),
    audit: [audit(actor, "reopen", now, from, "reopened")],
  };
}

export function linkDuplicate(issue: SupportIssue, actor: Actor, otherId: string, now: Date): Change {
  requireAdmin(actor);
  if (otherId === issue.id) throw new SupportTransitionError("an issue cannot duplicate itself");
  return {
    issue: { ...issue, duplicateOf: otherId, updatedAt: now },
    audit: [audit(actor, "link duplicate", now, issue.duplicateOf, otherId)],
  };
}

export function noteAdded(issue: SupportIssue, actor: Actor, now: Date): Change {
  requireAdmin(actor);
  return { issue: { ...issue, updatedAt: now }, audit: [audit(actor, "internal note", now, null, null)] };
}

export class SupportBadRequest extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "SupportBadRequest";
  }
}

/** Legal or dispute hold: expireAt is cleared on the issue and every child while it stands. */
export function placeHold(issue: SupportIssue, actor: Actor, reason: unknown, now: Date): Change {
  requireAdmin(actor);
  if (!isHoldReason(reason)) throw new SupportBadRequest("hold reason must be one of legal_requirement, chargeback, refund_dispute, suspected_fraud");
  if (issue.holdReason) throw new SupportTransitionError("already on hold");
  return {
    issue: withExpireAt({ ...issue, holdReason: reason, holdStartedAt: now, holdPlacedBy: actor.email, holdReviewedAt: now, updatedAt: now }),
    audit: [audit(actor, "place hold", now, null, reason, reason)],
  };
}

/**
 * Lifting a hold on a live account recomputes expireAt from the issue's state as of now. (A hold
 * lifted on an issue kept through account deletion deletes it instead: lib/support/service.)
 */
export function liftHold(issue: SupportIssue, actor: Actor, now: Date): Change {
  requireAdmin(actor);
  if (!issue.holdReason) throw new SupportTransitionError("not on hold");
  const derived = deriveIssue({ ...issue, holdReason: null, holdStartedAt: null, holdPlacedBy: null, holdReviewedAt: null }, now);
  return {
    issue: withExpireAt({ ...derived, updatedAt: now }),
    audit: [audit(actor, "lift hold", now, issue.holdReason, null, issue.holdReason)],
  };
}

/** The 90-day review of a standing hold: records that it was reviewed and still stands. */
export function markHoldReviewed(issue: SupportIssue, actor: Actor, now: Date): Change {
  requireAdmin(actor);
  if (!issue.holdReason) throw new SupportTransitionError("not on hold");
  return {
    issue: { ...issue, holdReviewedAt: now, updatedAt: now },
    audit: [audit(actor, "hold reviewed", now, issue.holdReason, issue.holdReason)],
  };
}

/**
 * Hold copies (lib/support/deletion-log, `holds/{recordId}` in the deletion-log database) are the
 * record of a hold that survives a restore of the main database. These keep the issue in line
 * with its copy. `actor` is an admin from the dashboard's out-of-sync actions, or "system" when
 * the after-restore re-delete puts a hold back.
 */
export interface HoldCopyFields {
  holdReason: HoldReason;
  holdStartedAt: Date;
}

/** Puts the hold back on the record from its copy (the copy is active, the record shows no hold). */
export function holdFromCopy(issue: SupportIssue, actor: Actor, copy: HoldCopyFields, now: Date, detail = "from hold copy"): Change {
  if (actor.kind === "trader") throw new SupportTransitionError("only a support admin can do this");
  if (!isHoldReason(copy.holdReason)) throw new SupportBadRequest("hold copy has no valid reason");
  return {
    issue: withExpireAt({
      ...issue,
      holdReason: copy.holdReason,
      holdStartedAt: copy.holdStartedAt,
      holdPlacedBy: issue.holdPlacedBy ?? actorLabel(actor),
      holdReviewedAt: issue.holdReviewedAt ?? copy.holdStartedAt,
      updatedAt: now,
    }),
    audit: [audit(actor, "re-apply hold", now, issue.holdReason, copy.holdReason, detail)],
  };
}

/** Takes the hold off the record because its copy says it was lifted (re-delete after restore). */
export function holdLiftedByCopy(issue: SupportIssue, actor: Actor, now: Date): Change {
  if (actor.kind === "trader") throw new SupportTransitionError("only a support admin can do this");
  if (!issue.holdReason) throw new SupportTransitionError("not on hold");
  const derived = deriveIssue({ ...issue, holdReason: null, holdStartedAt: null, holdPlacedBy: null, holdReviewedAt: null }, now);
  return {
    issue: withExpireAt({ ...derived, updatedAt: now }),
    audit: [audit(actor, "lift hold", now, issue.holdReason, null, "hold copy was lifted")],
  };
}

/** An audit line only: the copy changed to match the record; the record itself does not. */
export function holdCopyRepaired(issue: SupportIssue, actor: Actor, action: "re-apply hold" | "lift hold", detail: string, now: Date): Change {
  requireAdmin(actor);
  return { issue: { ...issue, updatedAt: now }, audit: [audit(actor, action, now, issue.holdReason, issue.holdReason, detail)] };
}

export function holdDueForReview(issue: SupportIssue, now: Date): boolean {
  if (!issue.holdReason) return false;
  const since = issue.holdReviewedAt ?? issue.holdStartedAt;
  return since !== null && now.getTime() - since.getTime() >= HOLD_REVIEW_DAYS * DAY_MS;
}
