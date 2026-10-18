/**
 * SUP-001: the storage Sophia's service code talks to. Firestore in the app
 * (lib/support/firestore-store, Admin SDK, server only); an in-memory copy in tests.
 *
 * Every Sophia collection is flat and top-level, so a record is (collection, id) and nothing else.
 * Inside `run`, all reads come before any write (Firestore's transaction rule); the writes commit
 * together or not at all.
 */
import type { SupportCollection } from "./model.ts";

export type SupportDoc = Record<string, unknown> & { id: string };

export interface SupportTx {
  get(collection: SupportCollection, id: string): Promise<SupportDoc | null>;
  where(collection: SupportCollection, field: string, value: string): Promise<SupportDoc[]>;
  set(collection: SupportCollection, doc: SupportDoc): void;
  delete(collection: SupportCollection, id: string): void;
}

export interface SupportStore {
  run<T>(work: (tx: SupportTx) => Promise<T>): Promise<T>;
  /** Records whose expireAt is before `now` (TTL will remove them). Counted, never returned. */
  countExpired(collection: SupportCollection, now: Date): Promise<number>;
  /** Newest 50 issues, ordered by createdAt then document id, both descending. */
  issuePage(cursor?: string | null): Promise<{ issues: SupportDoc[]; nextCursor: string | null }>;
  /** Oldest 50 urgent records with resolvedAt == null; callers derive/settle open-ness. */
  urgentIssues(): Promise<SupportDoc[]>;
  /** Whole-collection aggregates, independent of pagination and lazy resolution write-back. */
  issueCounts(now: Date): Promise<IssueCounts>;
  /** Held-record ids plus existence of the supplied active-copy ids; no issue settling. */
  issueHoldState(activeCopyIds: readonly string[]): Promise<{ heldIds: Set<string>; existingCopyIds: Set<string> }>;
}

export interface IssueCounts {
  total: number;
  open: number;
  urgentOpen: number;
  privacyOpen: number;
  overdue: number;
  onHold: number;
  holdsDueForReview: number;
  byStatus: Record<string, number>;
}

export interface SupportContext {
  store: SupportStore;
  now: () => Date;
  newId: () => string;
}
