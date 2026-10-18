/**
 * SUP-001, Nora's review fixes F2 and F4.
 * F2: the deletion-log liftHold call fails AFTER the record change (live and deleted accounts).
 * F4: kept/cut-down records always clear expireAt; Firestore hold copies never carry expireAt.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import * as S from "../lib/support/service.ts";
import * as deletionLog from "../lib/support/deletion-log.ts";
import * as model from "../lib/support/model.ts";
import { HOLD_OUT_OF_SYNC } from "../lib/support/copy.ts";
import { deleteSupportUserData } from "../lib/support/deletion.ts";
import { deleteAccountData, type AccountDeletionStep } from "../lib/deletion/account.ts";
import { redeleteAfterRestore } from "../lib/deletion/redelete.ts";
import type { TombstoneLog } from "../lib/support/deletion-log.ts";
import { ISSUE_CHILD_COLLECTIONS, SUPPORT_COLLECTIONS as C, type SupportIssue } from "../lib/support/model.ts";
import { formatSummary } from "../scripts/redelete-after-restore.mts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { DAY, admin, memoryContext, memoryLog } from "./helpers/support-memory.ts";

const A = admin();
const T = { uid: "trader-f2", email: "trader@example.test" };
type Mem = ReturnType<typeof memoryContext>;

const steps = (m: Mem, log: TombstoneLog): AccountDeletionStep[] => [
  { name: "support", run: async (uid, { dryRun }) => ({ ...(await deleteSupportUserData(m.ctx, uid, { dryRun, holds: await log.listHolds(), log })) }) },
];
const issueOf = (m: Mem, id: string) => m.col(C.issues).get(id) as unknown as SupportIssue | undefined;
const childrenOf = (m: Mem, id: string) => ISSUE_CHILD_COLLECTIONS.flatMap((c) => m.docs(c).filter((d) => d.issueId === id));
const backup = (m: Mem) => structuredClone([...m.data].map(([c, d]) => [c, [...d]] as const));
const restore = (m: Mem, b: ReturnType<typeof backup>) => {
  m.data.clear();
  for (const [c, docs] of b) m.data.set(c, new Map(structuredClone(docs)));
};
/** The deletion log, with liftHold failing (the deletion-log database is unavailable). */
const failingLift = (log: TombstoneLog): TombstoneLog => ({ ...log, liftHold: async () => { throw new Error("deletion-log unavailable"); } });

/** The real Firestore adapter (lib/deletion/tombstone-log) over an in-memory fake of the deletion-log database. */
function firestoreDeletionLog() {
  class FakeTimestamp {
    readonly d: Date;
    constructor(d: Date) { this.d = d; }
    static fromDate(d: Date) { return new FakeTimestamp(d); }
    toDate() { return this.d; }
  }
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  const writes: { collection: string; id: string; data: Record<string, unknown> }[] = [];
  const ref = (collection: string, id: string) => ({
    collection, id,
    async get() { const data = store.get(collection)?.get(id); return { exists: !!data, data: () => data }; },
    async set(data: Record<string, unknown>) { writes.push({ collection, id, data }); (store.get(collection) ?? store.set(collection, new Map()).get(collection)!).set(id, { ...data }); },
    async delete() { store.get(collection)?.delete(id); },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ref(name, id),
      async get() { return { docs: [...(store.get(name) ?? new Map())].map(([id, data]) => ({ id, data: () => data })) }; },
    }),
    async runTransaction(fn: (tx: unknown) => Promise<void>) {
      await fn({
        get: (r: ReturnType<typeof ref>) => r.get(),
        update: (r: ReturnType<typeof ref>, patch: Record<string, unknown>) => {
          const next = { ...store.get(r.collection)!.get(r.id)!, ...patch };
          writes.push({ collection: r.collection, id: r.id, data: next });
          store.get(r.collection)!.set(r.id, next);
        },
      });
    },
  };
  const mod = loadLearningAction("lib/deletion/tombstone-log.ts", {
    "server-only": {},
    "firebase-admin/firestore": { getFirestore: () => assert.fail("uses the given db"), Timestamp: FakeTimestamp },
    "@/lib/auth/admin": { getAdminApp: () => assert.fail("uses the given db") },
    "@/lib/support/deletion-log": deletionLog,
    "@/lib/support/model": model,
  }) as unknown as typeof import("../lib/deletion/tombstone-log.ts");
  const log = mod.firestoreTombstoneLog(db as never);
  return { log, store, writes, FakeTimestamp };
}

describe("SUP-001 F2: liftHold fails after the record change", () => {
  it("(a) live account: the record ends up not held, the copy stays active, and the dashboard shows Hold out of sync", async () => {
    const m = memoryContext();
    const mem = memoryLog();
    const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "billing question", summary: "refund dispute" });
    await S.placeIssueHold(m.ctx, mem.log, A, i.id, "refund_dispute");
    await assert.rejects(S.liftIssueHold(m.ctx, failingLift(mem.log), A, i.id), /deletion-log unavailable/);
    assert.equal(issueOf(m, i.id)!.holdReason, null, "record not held");
    assert.equal(mem.holds.get(i.id)!.liftedAt, null, "copy still active");
    const q = await S.listQueue(m.ctx, "all", await mem.log.listHolds());
    const row = q.rows.find((r) => r.id === i.id)!;
    assert.equal(row.holdOutOfSync, true);
    assert.equal(row.holdSync, "copy active, record not held");
    assert.equal(q.counts.holdsOutOfSync, 1);
    assert.equal(HOLD_OUT_OF_SYNC, "Hold out of sync");
    const holdsView = await S.listQueue(m.ctx, "holds", await mem.log.listHolds());
    assert.deepEqual(holdsView.rows.map((r) => r.id), [i.id], "listed in the holds view");
  });

  it("(b) deleted account: record and children gone, tombstone written, and the dashboard counts an active copy with no record", async () => {
    const m = memoryContext();
    const mem = memoryLog();
    const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "billing question", summary: "chargeback case" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "note", text: "evidence" });
    await S.placeIssueHold(m.ctx, mem.log, A, i.id, "chargeback");
    await deleteAccountData({ log: mem.log, steps: steps(m, mem.log), now: m.ctx.now }, T.uid);
    assert.equal(issueOf(m, i.id)!.accountDeleted, true);
    await assert.rejects(S.liftIssueHold(m.ctx, failingLift(mem.log), A, i.id), /deletion-log unavailable/);
    assert.equal(issueOf(m, i.id), undefined, "record gone");
    assert.equal(childrenOf(m, i.id).length, 0, "children gone");
    assert.ok(mem.entries.has(`supportIssue__${i.id}`), "tombstone exists");
    assert.equal(mem.holds.get(i.id)!.liftedAt, null, "copy still active");
    const q = await S.listQueue(m.ctx, "all", await mem.log.listHolds());
    assert.equal(q.counts.activeHoldCopiesWithoutRecord, 1);
  });
});

describe("SUP-001 F1: re-delete summary counts", () => {
  it("a kept issue whose copy was lifted, restored after its tombstones expired, is deleted and counted as liftedHoldsDeleted", async () => {
    const m = memoryContext();
    const mem = memoryLog();
    const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "billing question", summary: "fraud case" });
    await S.placeIssueHold(m.ctx, mem.log, A, i.id, "suspected_fraud");
    await deleteAccountData({ log: mem.log, steps: steps(m, mem.log), now: m.ctx.now }, T.uid);
    const before = backup(m); // kept, accountDeleted, held
    await S.liftIssueHold(m.ctx, mem.log, A, i.id);
    assert.equal(issueOf(m, i.id), undefined);
    restore(m, before);
    mem.entries.clear(); // both tombstones past their 42 days; only the lifted copy remains
    const dry = await redeleteAfterRestore({ log: mem.log, support: m.ctx, steps: steps(m, mem.log) }, { dryRun: true });
    assert.deepEqual([dry.holdCopies, dry.liftedHoldsDeleted], [1, 1]);
    assert.ok(issueOf(m, i.id), "dry run writes nothing");
    const run = await redeleteAfterRestore({ log: mem.log, support: m.ctx, steps: steps(m, mem.log) }, { dryRun: false });
    assert.equal(run.liftedHoldsDeleted, 1);
    assert.equal(issueOf(m, i.id), undefined);
    assert.ok(mem.entries.has(`supportIssue__${i.id}`), "tombstone written again");
    assert.match(formatSummary("vertsai-dev", run), /"liftedHoldsDeleted":1/);
  });
});

describe("SUP-001 F4: expireAt on kept records and on hold copies", () => {
  it("(a) a record resolved before the hold, then restored, is cut down under an active copy with expireAt cleared (issue and children)", async () => {
    const m = memoryContext();
    const mem = memoryLog();
    const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "billing question", summary: "chargeback later" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "reply", message: "Can you send the receipt?", waitForTrader: true });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "note", text: "internal" });
    m.advance(15 * DAY);
    await S.listQueue(m.ctx); // settles: closed after 14 days with no reply, so expireAt is set
    assert.ok(issueOf(m, i.id)!.expireAt instanceof Date, "resolved before the hold: expireAt set");
    assert.ok(childrenOf(m, i.id).every((d) => d.expireAt instanceof Date));
    const before = backup(m);

    await S.placeIssueHold(m.ctx, mem.log, A, i.id, "chargeback");
    await deleteAccountData({ log: mem.log, steps: steps(m, mem.log), now: m.ctx.now }, T.uid);
    restore(m, before); // the backup predates the hold: resolved, with expireAt, not held
    assert.ok(issueOf(m, i.id)!.expireAt instanceof Date);

    const summary = await redeleteAfterRestore({ log: mem.log, support: m.ctx, steps: steps(m, mem.log) }, { dryRun: false });
    assert.equal(summary.accountSteps.support!.holdsReappliedFromCopy, 1);
    const kept = issueOf(m, i.id)!;
    assert.equal(kept.accountDeleted, true);
    assert.equal(kept.holdReason, "chargeback");
    assert.ok(!("expireAt" in kept), "cut-down issue keeps no expireAt");
    const children = childrenOf(m, i.id);
    assert.ok(children.length >= 3);
    for (const d of children) assert.ok(!("expireAt" in d), `${String(d.id)} keeps no expireAt`);

    // F1: the script's one-line summary reports the hold counts.
    const line = JSON.parse(formatSummary("vertsai-dev", summary)) as Record<string, unknown> & { accountSteps: { support: Record<string, number> } };
    assert.equal(line.holdCopies, 1);
    assert.equal(typeof line.holdsReappliedFromCopy, "number");
    assert.equal(typeof line.liftedHoldsDeleted, "number");
    assert.equal(line.accountSteps.support.holdsReappliedFromCopy, 1);
    assert.equal(line.accountSteps.support.liftedHoldsDeleted, 0);
  });

  it("(b) the Firestore adapter: an active hold copy never has expireAt; a lifted one has exactly liftedAt + 42 days; reads never return it", async () => {
    const { log, store, writes, FakeTimestamp } = firestoreDeletionLog();
    const started = new Date("2026-10-01T12:00:00Z");
    const lifted = new Date("2026-10-02T12:00:00Z");
    const fortyTwoDays = deletionLog.TOMBSTONE_RETENTION_DAYS * DAY;
    assert.equal(deletionLog.TOMBSTONE_RETENTION_DAYS, 42);
    await log.putHold("issue-1", { kind: "supportIssue", holdReason: "chargeback", holdStartedAt: started, liftedAt: null });
    await log.liftHold("issue-1", lifted);
    await log.putHold("issue-2", { kind: "supportIssue", holdReason: "legal_requirement", holdStartedAt: started, liftedAt: new Date("2026-10-03T00:00:00Z") });
    const holdWrites = writes.filter((w) => w.collection === deletionLog.HOLD_COPY_COLLECTION);
    assert.equal(holdWrites.length, 3);
    const [placed, liftedWrite, putLifted] = holdWrites;
    assert.deepEqual(Object.keys(placed!.data).sort(), ["holdReason", "holdStartedAt", "kind", "liftedAt"], "an active copy is exactly these fields");
    assert.ok(!("expireAt" in placed!.data), "no expireAt on an active hold copy");
    for (const [w, at] of [[liftedWrite!, lifted], [putLifted!, new Date("2026-10-03T00:00:00Z")]] as const) {
      assert.deepEqual(Object.keys(w.data).sort(), ["expireAt", "holdReason", "holdStartedAt", "kind", "liftedAt"], "a lifted copy adds expireAt only");
      assert.ok(w.data.liftedAt instanceof FakeTimestamp && w.data.expireAt instanceof FakeTimestamp);
      assert.equal((w.data.liftedAt as InstanceType<typeof FakeTimestamp>).toDate().getTime(), at.getTime());
      assert.equal((w.data.expireAt as InstanceType<typeof FakeTimestamp>).toDate().getTime(), at.getTime() + fortyTwoDays, "expireAt = liftedAt + 42 days");
    }
    // A second lift leaves the lifted copy (and its expireAt) as it was.
    await log.liftHold("issue-1", new Date("2026-10-09T00:00:00Z"));
    assert.equal(writes.filter((w) => w.collection === deletionLog.HOLD_COPY_COLLECTION).length, 3);
    // Re-applying a hold on a lifted copy writes an active copy again, with no expireAt left over.
    await log.putHold("issue-1", { kind: "supportIssue", holdReason: "chargeback", holdStartedAt: new Date("2026-10-10T00:00:00Z"), liftedAt: null });
    assert.ok(!("expireAt" in store.get(deletionLog.HOLD_COPY_COLLECTION)!.get("issue-1")!), "a re-applied copy has no expireAt");
    // expireAt is storage only: it never comes back on a copy that is read.
    const read = await log.getHold("issue-2");
    assert.ok(read && !("expireAt" in read));
    for (const copy of (await log.listHolds()).values()) assert.ok(!("expireAt" in copy));
  });

  it("(c) through the service: lifting writes expireAt = liftedAt + 42 days on the copy after the record; placing and re-applying leave none; a failed copy write is still Hold out of sync", async () => {
    const m = memoryContext();
    const { log, store } = firestoreDeletionLog();
    const stored = (id: string) => store.get(deletionLog.HOLD_COPY_COLLECTION)!.get(id)!;
    const millis = (v: unknown) => (v as { toDate(): Date }).toDate().getTime();
    const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "billing question", summary: "chargeback window" });
    await S.placeIssueHold(m.ctx, log, A, i.id, "chargeback");
    assert.ok(!("expireAt" in stored(i.id)), "placed copy: no expireAt");
    m.advance(3 * DAY);
    const liftedAt = m.now;
    await S.liftIssueHold(m.ctx, log, A, i.id);
    assert.equal(millis(stored(i.id).liftedAt), liftedAt.getTime());
    assert.equal(millis(stored(i.id).expireAt), liftedAt.getTime() + 42 * DAY, "lifted copy: expireAt exactly liftedAt + 42 days");
    // Placed again: the copy is active, the old expireAt is gone.
    m.advance(DAY);
    await S.placeIssueHold(m.ctx, log, A, i.id, "legal_requirement");
    assert.equal(stored(i.id).liftedAt, null);
    assert.ok(!("expireAt" in stored(i.id)), "re-placed copy: no expireAt");
    // Record held, copy missing → re-apply writes the copy from the record, active, no expireAt.
    await log.deleteHold(i.id);
    await S.reapplyIssueHold(m.ctx, log, A, i.id);
    assert.equal(stored(i.id).liftedAt, null);
    assert.ok(!("expireAt" in stored(i.id)), "re-applied copy: no expireAt");
    // Record first, then the copy: if the copy write fails the record is lifted and the pair shows Hold out of sync.
    const failing = { ...log, liftHold: async () => { throw new Error("deletion-log unavailable"); } };
    await assert.rejects(S.liftIssueHold(m.ctx, failing, A, i.id));
    const issue = m.col(C.issues).get(i.id) as unknown as SupportIssue;
    assert.equal(issue.holdReason ?? null, null, "the record was lifted first");
    assert.equal(deletionLog.holdSync(issue, await log.getHold(i.id)), "copy active, record not held");
    assert.ok(!("expireAt" in stored(i.id)), "the copy is still active, with no expireAt");
  });
});
