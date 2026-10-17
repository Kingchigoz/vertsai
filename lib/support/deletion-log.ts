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
import { DAY_MS } from "./model.ts";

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

/** Where tombstones are written and read. */
export interface TombstoneLog {
  write(t: Tombstone): Promise<void>;
  list(): Promise<Tombstone[]>;
  hasAccount(uid: string): Promise<boolean>;
}
