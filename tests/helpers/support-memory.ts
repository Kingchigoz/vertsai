/**
 * SUP-001 tests: an in-memory SupportStore and TombstoneLog. No Firestore project, no network.
 * Like a Firestore transaction, every read must come before any write, and the writes of one
 * `run` apply together only if the work finishes.
 */
import assert from "node:assert/strict";

import type { Tombstone, TombstoneLog } from "../../lib/support/deletion-log.ts";
import { tombstoneId } from "../../lib/support/deletion-log.ts";
import type { SupportCollection } from "../../lib/support/model.ts";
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
  const store: SupportStore = {
    async run(work) {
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
    },
    async countExpired(c, now) {
      return [...col(c).values()].filter((d) => d.expireAt instanceof Date && d.expireAt.getTime() < now.getTime()).length;
    },
    async allIssues() {
      return [...col("supportIssues").values()].map(clone);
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
  const log: TombstoneLog = {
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
  return { log, entries };
}

export const admin = (email = "admin@example.test") => ({ kind: "admin" as const, uid: `admin-${email}`, email });
