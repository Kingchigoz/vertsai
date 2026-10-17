/**
 * SUP-001 "Ask Sophia": the support data model.
 *
 * Fully separate from AI Coach: its own collections, its own records, its own limits. Nothing in
 * lib/support imports a Coach module and no Coach module imports this (tests/support-separation).
 *
 * Every Sophia record is a flat, top-level Firestore document. There are no subcollections, so a
 * Firestore TTL policy on `expireAt` (which does not cascade) removes each record on its own: every
 * child of an issue carries the issue's id and its own copy of the issue's `expireAt`, written in
 * the same commit as the issue's.
 */

/** Firestore collections Sophia owns. Each needs a TTL policy on `expireAt` (King, push time). */
export const SUPPORT_COLLECTIONS = {
  chats: "supportChats",
  issues: "supportIssues",
  messages: "supportMessages",
  sharedItems: "supportSharedItems",
  notes: "supportNotes",
  audit: "supportAudit",
  usage: "supportUsage",
} as const;
export type SupportCollection = (typeof SUPPORT_COLLECTIONS)[keyof typeof SUPPORT_COLLECTIONS];
export const SUPPORT_COLLECTION_NAMES: readonly SupportCollection[] = Object.values(SUPPORT_COLLECTIONS);

/** Collections whose records belong to an issue (they carry `issueId` and follow its `expireAt`). */
export const ISSUE_CHILD_COLLECTIONS: readonly SupportCollection[] = [
  SUPPORT_COLLECTIONS.chats,
  SUPPORT_COLLECTIONS.messages,
  SUPPORT_COLLECTIONS.sharedItems,
  SUPPORT_COLLECTIONS.notes,
  SUPPORT_COLLECTIONS.audit,
];

/** Collections whose records belong to a chat that has no issue (they carry `chatId`). */
export const CHAT_CHILD_COLLECTIONS: readonly SupportCollection[] = [
  SUPPORT_COLLECTIONS.messages,
  SUPPORT_COLLECTIONS.sharedItems,
];

/** The six issue statuses, exactly (King via Whisky, 2026-10-17). No other status exists. */
export const ISSUE_STATUSES = [
  "recorded",
  "team on it",
  "waiting on trader",
  "waiting on engineering",
  "fixed",
  "reopened",
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** Categories a trader can pick. The first five are critical (urgent, Incident Response). */
export const URGENT_CATEGORIES = ["app down", "data lost or wrong", "login failure", "payment failure", "security"] as const;
/**
 * CR-012: a request to access, correct or delete personal data, or a privacy complaint. Always a
 * person's to handle, never Sophia's; due 30 days after it was received.
 */
export const PRIVACY_REQUEST = "privacy_request" as const;
export const OTHER_CATEGORIES = ["how Vertsai works", "billing question", "importing trades", "something looks wrong", "other"] as const;
export const ISSUE_CATEGORIES = [...URGENT_CATEGORIES, PRIVACY_REQUEST, ...OTHER_CATEGORIES] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export function isIssueCategory(value: unknown): value is IssueCategory {
  return typeof value === "string" && (ISSUE_CATEGORIES as readonly string[]).includes(value);
}
export function isUrgentCategory(category: IssueCategory): boolean {
  return (URGENT_CATEGORIES as readonly string[]).includes(category);
}

/** How the category reads in the form and the dashboard. */
export function categoryLabel(category: string): string {
  return category === PRIVACY_REQUEST ? "Privacy request (see, correct or delete your data, or a complaint)" : category;
}

/** Days Vertsai has to answer a privacy request (privacy policy: "We will answer within 30 days"). */
export const PRIVACY_RESPONSE_DAYS = 30;

/** Legal or dispute hold reasons, exactly (Victoria's ruling via Atlas, 2026-10-17). */
export const HOLD_REASONS = ["legal_requirement", "chargeback", "refund_dispute", "suspected_fraud"] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];
export function isHoldReason(value: unknown): value is HoldReason {
  return typeof value === "string" && (HOLD_REASONS as readonly string[]).includes(value);
}

export const DAY_MS = 86_400_000;
/** A hold is flagged "due for review" this many days after it was placed or last reviewed. Holds never lift on their own. */
export const HOLD_REVIEW_DAYS = 90;
/** Chats and issues are deleted this many days after they are resolved. */
export const RESOLVED_RETENTION_DAYS = 30;
/** King: an issue waiting on the trader resolves on its own after this many days without a reply. */
export const AUTO_RESOLVE_DAYS = 14;
/** Marco: the admin/dashboard label for an issue closed after 14 days with no trader reply. */
export const AUTO_RESOLVED_REASON = "Closed: no reply in 14 days";
export const FIXED_REASON = "fixed";
export type Resolution = typeof FIXED_REASON | typeof AUTO_RESOLVED_REASON;

/**
 * Response deadlines (Marco's ruling via Atlas): how soon an escalated issue must be ACCEPTED by
 * the team. Critical issues (the urgent categories: security, payment, data exposure, a locked-out
 * trader, app down, data lost) within 4 hours; any other escalated issue within 48 hours. Privacy
 * and identity requests (CR-012/CR-013) keep their 30-day due date (PRIVACY_RESPONSE_DAYS).
 * INTERNAL ONLY: they drive the dashboard's deadline column and overdue flag and are never shown
 * to traders (tests/support-deadlines).
 */
export const URGENT_RESPONSE_HOURS = 4;
export const NORMAL_RESPONSE_HOURS = 48;

/** Who did something. Admins are identified by the verified email the config lists. */
export type Actor = { kind: "trader"; uid: string } | { kind: "admin"; uid: string; email: string } | { kind: "system" };

export interface KingApproval {
  /** The admin who recorded King's approval in the dashboard. */
  recordedBy: string;
  recordedAt: Date;
  /** Where King approved (for example the Whisky message). Required, free text. */
  reference: string;
}

export interface SupportIssue {
  id: string;
  uid: string;
  /** Masked at creation (t***@e***); the raw address is never stored on the issue. */
  traderMasked: string;
  category: IssueCategory;
  urgent: boolean;
  status: IssueStatus;
  summary: string;
  /** CR-012: server time the privacy request arrived (also when it is urgent); null otherwise. */
  receivedAt: Date | null;
  /**
   * CR-012: this is a privacy request: the privacy_request category, or a critical (urgent) issue
   * whose summary is a privacy request. An urgent one keeps its 4h acceptance deadline (deadlineAt)
   * AND its 30-day due date (privacyDueAt). Absent on records made before this field.
   */
  privacyRequest?: boolean;
  /** CR-012: receivedAt + 30 days for every privacy request; null otherwise. Internal only. */
  privacyDueAt?: Date | null;
  /** CR-012: the trader asked for the Privacy Officer. */
  privacyOfficer: boolean;
  /**
   * Where a privacy-officer request was routed: the role holder configured in
   * SUPPORT_PRIVACY_OFFICER, or null (the unassigned queue). Not the owner: "team on it" and the
   * owner still come only from someone accepting the issue.
   */
  routedTo: string | null;
  chatId: string | null;
  ownerEmail: string | null;
  duplicateOf: string | null;
  evidence: string | null;
  kingApproval: KingApproval | null;
  waitingSince: Date | null;
  resolvedAt: Date | null;
  resolution: Resolution | null;
  /** Legal or dispute hold. Never shown to the trader. While set, nothing on the issue expires. */
  holdReason: HoldReason | null;
  holdStartedAt: Date | null;
  holdPlacedBy: string | null;
  holdReviewedAt: Date | null;
  /** Set on a held issue kept through its trader's account deletion (and on each kept child). */
  accountDeleted?: true;
  accountDeletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  deadlineAt: Date;
  expireAt?: Date;
}

export interface SupportChat {
  id: string;
  uid: string;
  issueId: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Set when the trader ends a chat that never became an issue. */
  resolvedAt: Date | null;
  expireAt?: Date;
}

export interface SupportMessage {
  id: string;
  uid: string;
  chatId: string | null;
  issueId: string | null;
  from: "trader" | "sophia" | "team";
  text: string;
  /** Approved knowledge-base article Sophia answered from, when she did. */
  articleId: string | null;
  createdAt: Date;
  accountDeleted?: true;
  accountDeletedAt?: Date;
  expireAt?: Date;
}

/** One item the trader chose to share: a reference only. Support code never reads the item. */
export interface SupportSharedItem {
  id: string;
  uid: string;
  chatId: string | null;
  issueId: string | null;
  kind: "trade";
  itemId: string;
  createdAt: Date;
  accountDeleted?: true;
  accountDeletedAt?: Date;
  expireAt?: Date;
}

/** Internal note: admins only, never returned by any trader path. */
export interface SupportNote {
  id: string;
  uid: string;
  issueId: string;
  author: string;
  text: string;
  createdAt: Date;
  expireAt?: Date;
}

export interface SupportAuditEntry {
  id: string;
  uid: string;
  issueId: string;
  actor: string;
  action: string;
  from: string | null;
  to: string | null;
  detail: string | null;
  at: Date;
  accountDeleted?: true;
  accountDeletedAt?: Date;
  expireAt?: Date;
}

export interface SupportUsage {
  id: string;
  uid: string;
  day: string;
  count: number;
  expireAt?: Date;
}

export function actorLabel(actor: Actor): string {
  if (actor.kind === "system") return "system";
  if (actor.kind === "trader") return "trader";
  return actor.email;
}
