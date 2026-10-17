/**
 * SUP-001 / CR-010: the deletion log, so a restored backup cannot bring deleted data back.
 *
 * Every account deletion writes one tombstone to a SEPARATE Firestore database (default id
 * "deletion-log", set by DELETION_LOG_DATABASE_ID), before anything is deleted. After any restore,
 * scripts/redelete-after-restore.mts reads every tombstone and deletes the data again. Records
 * removed by TTL expiry need no tombstone: their expireAt is in the past, so TTL removes them again.
 *
 * A tombstone is exactly { kind, uid | id, deletedAt, expireAt } and nothing else: no email, name
 * or content.
 */
import { DAY_MS, type HoldReason, type SupportIssue } from "./model.ts";

/**
 * How long a tombstone is kept: as long as the oldest backup it might have to answer for.
 * Weekly backups are kept 35 days and point-in-time recovery 7 days: 35 + a 7-day margin = 42.
 * Compliance changes this here and nowhere else.
 */
export const TOMBSTONE_RETENTION_DAYS = 42;
export const DELETION_LOG_DEFAULT_DATABASE = "deletion-log";
export const TOMBSTONE_COLLECTION = "tombstones";

export function deletionLogDatabaseId(env: Record<string, string | undefined> = process.env): string {
  const value = env.DELETION_LOG_DATABASE_ID?.trim();
  return value ? value : DELETION_LOG_DEFAULT_DATABASE;
}

/**
 * Two kinds. "account": written by every account deletion, covering all of that trader's data.
 * "supportIssue": written when one issue is deleted outside TTL expiry, which happens when a hold
 * that kept it through its trader's account deletion is lifted (lib/support/deletion).
 */
export type Tombstone =
  | { kind: "account"; uid: string; deletedAt: Date; expireAt: Date }
  | { kind: "supportIssue"; id: string; deletedAt: Date; expireAt: Date };

const tombstoneExpiry = (deletedAt: Date) => new Date(deletedAt.getTime() + TOMBSTONE_RETENTION_DAYS * DAY_MS);

export function accountTombstone(uid: string, deletedAt: Date): Tombstone {
  return { kind: "account", uid, deletedAt, expireAt: tombstoneExpiry(deletedAt) };
}

export function issueTombstone(id: string, deletedAt: Date): Tombstone {
  return { kind: "supportIssue", id, deletedAt, expireAt: tombstoneExpiry(deletedAt) };
}

/** Deterministic id, so writing the same tombstone twice is one document. */
export function tombstoneId(t: Tombstone): string {
  return t.kind === "account" ? `account__${t.uid}` : `supportIssue__${t.id}`;
}

/**
 * Hold copies (Atlas/Nora): `holds/{recordId}` in the same deletion-log database. An ACTIVE copy is
 * exactly { kind, holdReason, holdStartedAt, liftedAt: null } and NO expireAt, so a restore of the
 * main database can never lose a standing hold. A LIFTED copy also carries
 * expireAt = liftedAt + TOMBSTONE_RETENTION_DAYS (Atlas): long enough to answer for every backup
 * taken before the lift, like a tombstone, and then removed by TTL (lib/deletion/redelete).
 * Placing a hold writes the copy first, then the record (a failed record write undoes the copy);
 * lifting updates the record first, then sets liftedAt and expireAt (lib/support/service).
 */
export const HOLD_COPY_COLLECTION = "holds";

export interface HoldCopy {
  kind: "supportIssue";
  holdReason: HoldReason;
  holdStartedAt: Date;
  liftedAt: Date | null;
}

/** When a lifted hold copy expires: the same 42 days as a tombstone written at the lift. */
export const liftedHoldCopyExpireAt = (liftedAt: Date): Date => tombstoneExpiry(liftedAt);

export const holdCopyActive = (copy: HoldCopy | null | undefined): copy is HoldCopy => !!copy && copy.liftedAt === null;

export type HoldSync = "in sync" | "copy active, record not held" | "record held, no active copy";

/** Whether an issue and its hold copy agree. A missing copy counts as "no active copy". */
export function holdSync(issue: Pick<SupportIssue, "holdReason">, copy: HoldCopy | null | undefined): HoldSync {
  const recordHeld = typeof issue.holdReason === "string" && issue.holdReason.length > 0;
  const copyHeld = holdCopyActive(copy);
  if (recordHeld === copyHeld) return "in sync";
  return copyHeld ? "copy active, record not held" : "record held, no active copy";
}

/** Where tombstones and hold copies are written and read: the deletion-log database. */
export interface TombstoneLog {
  write(t: Tombstone): Promise<void>;
  list(): Promise<Tombstone[]>;
  hasAccount(uid: string): Promise<boolean>;
  getHold(recordId: string): Promise<HoldCopy | null>;
  putHold(recordId: string, copy: HoldCopy): Promise<void>;
  deleteHold(recordId: string): Promise<void>;
  /** Sets liftedAt on an active copy; a missing or already-lifted copy is left as it is. */
  liftHold(recordId: string, liftedAt: Date): Promise<void>;
  listHolds(): Promise<Map<string, HoldCopy>>;
}
