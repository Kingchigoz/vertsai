/**
 * SUP-001 tests: an in-memory SupportStore and TombstoneLog. No Firestore project, no network.
 * Like a Firestore transaction, every read must come before any write, and the writes of one
 * `run` apply together only if the work finishes.
 */
import assert from "node:assert/strict";

import type { HoldCopy, Tombstone, TombstoneLog } from "../../lib/support/deletion-log.ts";
import { tombstoneId } from "../../lib/support/deletion-log.ts";
import { decodeIssueCursor, encodeIssueCursor, SUPPORT_QUEUE_PAGE_SIZE } from "../../lib/support/queue-page.ts";
import { countQueue } from "../../lib/support/queue-counts.ts";
import { DAY_MS, HOLD_REASONS, HOLD_REVIEW_DAYS, type SupportCollection } from "../../lib/support/model.ts";
import type { SupportContext, SupportDoc, SupportStore, SupportTx } from "../../lib/support/store.ts";

export const DAY = 86_400_000;

export function memoryStore() {
  const data = new Map<string, Map<string, SupportDoc>>();
  const writes: string[] = [];
  const reads: string[] = [];
  const col = (c: string) => {
    if (!data.has(c)) data.set(c, new Map());
    return data.get(c)!;
  };
  const clone = <T>(v: T): T => structuredClone(v);
  // Serialise transactions like Firestore's conflict retries; a failed transaction releases the next.
  let tail: Promise<unknown> = Promise.resolve();
  const store: SupportStore = {
    run(work) {
      const result = tail.then(async () => {
        const pending: (() => void)[] = [];
        let wrote = false;
        const tx: SupportTx = {
          async get(c: SupportCollection, id: string) {
            assert.equal(wrote, false, "read after write in one transaction");
            reads.push(`${c}/${id}`);
            const doc = col(c).get(id);
            return doc ? clone(doc) : null;
          },
          async where(c: SupportCollection, field: string, value: string) {
            assert.equal(wrote, false, "read after write in one transaction");
            reads.push(`${c}?${field}`);
            return [...col(c).values()].filter((d) => d[field] === value).map(clone);
          },
          set(c: SupportCollection, doc: SupportDoc) {
            wrote = true;
            for (const [k, v] of Object.entries(doc)) assert.notEqual(v, undefined, `undefined field ${k}`);
            const copy = clone(doc);
            pending.push(() => {
              col(c).set(doc.id, copy);
              writes.push(`set ${c}/${doc.id}`);
            });
          },
          delete(c: SupportCollection, id: string) {
            wrote = true;
            pending.push(() => {
              col(c).delete(id);
              writes.push(`delete ${c}/${id}`);
            });
          },
        };
        const out = await work(tx);
        for (const apply of pending) apply();
        return out;
      });
      tail = result.catch(() => {});
      return result;
    },
    async countExpired(c, now) {
      return [...col(c).values()].filter((d) => d.expireAt instanceof Date && d.expireAt.getTime() < now.getTime()).length;
    },
    async urgentIssues() {
      const issues = [...col("supportIssues").values()]
        .filter((d) => d.urgent === true && d.resolvedAt === null && d.createdAt instanceof Date)
        .sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime() || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)))
        .slice(0, SUPPORT_QUEUE_PAGE_SIZE).map(clone);
      reads.push(...issues.map((d) => `supportIssues/${d.id}`));
      return issues;
    },
    issueCounts(now) {
      return countQueue(now, async (clauses) => [...col("supportIssues").values()].filter((doc) => clauses.some((clause) => clause.every(([field, op, value]) => {
        const actual = doc[field];
        if (actual === undefined) return false;
        if (op === "==") return actual === value;
        if (op === "in") return (value as readonly unknown[]).includes(actual);
        return actual instanceof Date && value instanceof Date && (op === "<" ? actual < value : actual <= value);
      }))).length);
    },
    async issueHoldState(activeCopyIds, now) {
      const held = [...col("supportIssues").values()].filter((d) => HOLD_REASONS.includes(d.holdReason as typeof HOLD_REASONS[number]));
      return {
        heldIds: new Set(held.map((d) => d.id)),
        holdsDueForReview: held.filter((d) => {
          const since = d.holdReviewedAt ?? d.holdStartedAt;
          return since instanceof Date && since.getTime() <= now.getTime() - HOLD_REVIEW_DAYS * DAY_MS;
        }).length,
        existingCopyIds: new Set(activeCopyIds.filter((id) => col("supportIssues").has(id))),
      };
    },
    async issuePage(cursor) {
      const after = decodeIssueCursor(cursor);
      const time = (d: SupportDoc) => (d.createdAt as Date).getTime();
      const ordered = [...col("supportIssues").values()]
        .filter((d) => d.createdAt instanceof Date)
        .sort((a, b) => time(b) - time(a) || Buffer.compare(Buffer.from(b.id), Buffer.from(a.id)))
        .filter((d) => !after || time(d) < after.createdAt.getTime() || (time(d) === after.createdAt.getTime() && Buffer.compare(Buffer.from(d.id), Buffer.from(after.id)) < 0));
      const issues = ordered.slice(0, SUPPORT_QUEUE_PAGE_SIZE).map(clone);
      reads.push(...issues.map((d) => `supportIssues/${d.id}`));
      const last = issues.at(-1);
      return { issues, nextCursor: ordered.length > SUPPORT_QUEUE_PAGE_SIZE && last ? encodeIssueCursor(last.createdAt as Date, last.id) : null };
    },
  };
  return {
    store,
    data,
    writes,
    reads,
    col,
    docs: (c: SupportCollection) => [...col(c).values()],
    put: (c: SupportCollection, doc: SupportDoc) => col(c).set(doc.id, clone(doc)),
    snapshot: () => JSON.stringify([...data].map(([c, m]) => [c, [...m].sort()])),
  };
}

export function memoryContext(start = new Date("2026-10-01T12:00:00Z")) {
  const mem = memoryStore();
  let now = start.getTime();
  let n = 0;
  const ctx: SupportContext = { store: mem.store, now: () => new Date(now), newId: () => `id${String(++n).padStart(4, "0")}` };
  return {
    ...mem,
    ctx,
    at: (date: Date) => {
      now = date.getTime();
    },
    advance: (ms: number) => {
      now += ms;
    },
    get now() {
      return new Date(now);
    },
  };
}

export function memoryLog(options: { failWrites?: boolean } = {}) {
  const entries = new Map<string, Tombstone>();
  const holds = new Map<string, HoldCopy>();
  const events: string[] = [];
  const log: TombstoneLog = {
    async getHold(id) {
      const copy = holds.get(id);
      return copy ? structuredClone(copy) : null;
    },
    async putHold(id, copy) {
      assert.deepEqual(Object.keys(copy).sort(), ["holdReason", "holdStartedAt", "kind", "liftedAt"], "hold copy shape, no expireAt");
      events.push(`putHold ${id}`);
      holds.set(id, structuredClone(copy));
    },
    async deleteHold(id) {
      events.push(`deleteHold ${id}`);
      holds.delete(id);
    },
    async liftHold(id, liftedAt) {
      const copy = holds.get(id);
      if (!copy || copy.liftedAt !== null) return;
      events.push(`liftHold ${id}`);
      holds.set(id, { ...copy, liftedAt });
    },
    async listHolds() {
      return new Map([...holds].map(([id, c]) => [id, structuredClone(c)]));
    },
    async write(t) {
      if (options.failWrites) throw new Error("deletion-log unavailable");
      entries.set(tombstoneId(t), structuredClone(t));
    },
    async list() {
      return [...entries.values()].map((t) => structuredClone(t));
    },
    async hasAccount(uid) {
      return entries.has(`account__${uid}`);
    },
  };
  return { log, entries, holds, events };
}

export const admin = (email = "admin@example.test") => ({ kind: "admin" as const, uid: `admin-${email}`, email });
