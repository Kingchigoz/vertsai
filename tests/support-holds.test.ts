import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import { deleteSupportUserData } from "../lib/support/deletion.ts";
import { deleteAccountData, type AccountDeletionStep } from "../lib/deletion/account.ts";
import { redeleteAfterRestore } from "../lib/deletion/redelete.ts";
import { holdSync, type TombstoneLog } from "../lib/support/deletion-log.ts";
import { HOLD_OUT_OF_SYNC } from "../lib/support/copy.ts";
import { SUPPORT_COLLECTION_NAMES, SUPPORT_COLLECTIONS as C } from "../lib/support/model.ts";
import type { SupportContext } from "../lib/support/store.ts";
import { DAY, admin, memoryContext, memoryLog } from "./helpers/support-memory.ts";

const A = admin();
const T = { uid: "trader-h", email: "trader@example.test" };
const KEEP = { uid: "trader-other", email: "other@example.test" };
type Mem = ReturnType<typeof memoryContext>;

const issueOf = (m: Mem, id: string) => m.col(C.issues).get(id)!;
const ofTrader = (m: Mem, uid: string) => SUPPORT_COLLECTION_NAMES.flatMap((c) => m.docs(c).filter((d) => d.uid === uid).map((d) => `${c}:${d.id}`)).sort();
const auditActions = (m: Mem, id: string) => m.docs(C.audit).filter((a) => a.issueId === id).sort((a, b) => (a.at as Date).getTime() - (b.at as Date).getTime()).map((a) => `${a.actor}:${a.action}`);
const backup = (m: Mem) => structuredClone([...m.data].map(([c, d]) => [c, [...d]] as const));
const restore = (m: Mem, b: ReturnType<typeof backup>) => {
  m.data.clear();
  for (const [c, docs] of b) m.data.set(c, new Map(structuredClone(docs)));
};
/** The live account-deletion steps: the support step gets the hold copies, as lib/deletion/server does. */
const steps = (m: Mem, log: TombstoneLog): AccountDeletionStep[] => [
  { name: "support", run: async (uid, { dryRun }) => ({ ...(await deleteSupportUserData(m.ctx, uid, { dryRun, holds: await log.listHolds(), log })) }) },
];
const deleteAccount = (m: Mem, log: TombstoneLog) => deleteAccountData({ log, steps: steps(m, log), now: m.ctx.now }, T.uid);
const redelete = (m: Mem, log: TombstoneLog, dryRun = false) => redeleteAfterRestore({ log, support: m.ctx, steps: steps(m, log) }, { dryRun });

/** One trader's issue with a message, an internal note and a shared item; plus another trader's issue. */
async function seed(m: Mem) {
  const i = await S.talkToPerson(m.ctx, T, { chatId: null, category: "billing question", summary: "charged twice" });
  await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
  await S.applyAdminOp(m.ctx, A, i.id, { op: "reply", message: "Looking into it", waitForTrader: false });
  await S.applyAdminOp(m.ctx, A, i.id, { op: "note", text: "internal" });
  await S.shareTrade(m.ctx, T.uid, { issueId: i.id }, "tradeX", async () => true);
  const other = await S.talkToPerson(m.ctx, KEEP, { chatId: null, category: "other", summary: "unrelated" });
  return { id: i.id, other: other.id };
}

/** The kept set after a cut-down: the issue, its messages, audit, shared items and notes, all accountDeleted, no expireAt. */
function assertCutDown(m: Mem, id: string) {
  const kept = ofTrader(m, T.uid);
  assert.ok(kept.includes(`${C.issues}:${id}`));
  for (const key of kept) {
    const [c, docId] = key.split(":") as [string, string];
    assert.ok([C.issues, C.messages, C.audit, C.sharedItems, C.notes].includes(c as never), `${key} is not in the kept set`);
    const d = m.col(c).get(docId)!;
    assert.equal(d.accountDeleted, true, key);
    assert.ok(!("expireAt" in d), `${key} keeps no expireAt under hold`);
  }
  assert.deepEqual(m.docs(C.notes).filter((n) => n.uid === T.uid).map((n) => n.issueId), [id], "the held issue's note is kept");
}

describe("SUP-001 hold copies (deletion-log holds/{recordId})", () => {
  it("placing a hold writes the copy first, then the record; the copy is exactly {kind, holdReason, holdStartedAt, liftedAt} with no expireAt", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    const log: TombstoneLog = {
      ...mem.log,
      async putHold(recordId, copy) {
        assert.equal(issueOf(m, recordId).holdReason, null, "record not yet held when the copy is written");
        await mem.log.putHold(recordId, copy);
      },
    };
    const issue = await S.placeIssueHold(m.ctx, log, A, id, "chargeback");
    assert.equal(issueOf(m, id).holdReason, "chargeback");
    assert.deepEqual(mem.holds.get(id), { kind: "supportIssue", holdReason: "chargeback", holdStartedAt: issue.holdStartedAt, liftedAt: null });
    assert.deepEqual(Object.keys(mem.holds.get(id)!).sort(), ["holdReason", "holdStartedAt", "kind", "liftedAt"]);
  });

  it("a bad reason (400) or a non-admin writes no copy and no record change", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    await assert.rejects(S.placeIssueHold(m.ctx, mem.log, A, id, "other"), (e: unknown) => (e as { status?: number }).status === 400);
    await assert.rejects(S.placeIssueHold(m.ctx, mem.log, { kind: "trader", uid: T.uid } as never, id, "chargeback"), /support admin/);
    assert.equal(mem.holds.size, 0);
    assert.equal(issueOf(m, id).holdReason, null);
  });

  it("place-failure rollback: if the record write fails, the copy is deleted (or the earlier lifted copy put back)", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    let runs = 0;
    let failAt = -1;
    const failing: SupportContext = {
      ...m.ctx,
      store: {
        ...m.ctx.store,
        run: (work) => {
          runs += 1;
          if (runs === failAt) return Promise.reject(new Error("main database unavailable"));
          return m.ctx.store.run(work);
        },
      },
    };
    runs = 0;
    failAt = 2; // the read succeeds, the record write fails
    await assert.rejects(S.placeIssueHold(failing, mem.log, A, id, "chargeback"), /main database unavailable/);
    assert.equal(mem.holds.has(id), false, "copy deleted");
    assert.deepEqual(mem.events, [`putHold ${id}`, `deleteHold ${id}`]);
    assert.equal(issueOf(m, id).holdReason, null);

    await S.placeIssueHold(m.ctx, mem.log, A, id, "refund_dispute");
    await S.liftIssueHold(m.ctx, mem.log, A, id);
    const lifted = structuredClone(mem.holds.get(id)!);
    assert.ok(lifted.liftedAt instanceof Date);
    runs = 0;
    failAt = 2;
    await assert.rejects(S.placeIssueHold(failing, mem.log, A, id, "chargeback"));
    assert.deepEqual(mem.holds.get(id), lifted, "the earlier lifted copy is back");
    assert.equal(issueOf(m, id).holdReason, null);
  });

  it("lifting a hold updates the record first, then sets liftedAt on the copy", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, id, "chargeback");
    const log: TombstoneLog = {
      ...mem.log,
      async liftHold(recordId, at) {
        assert.equal(issueOf(m, recordId).holdReason, null, "record already lifted when the copy is updated");
        await mem.log.liftHold(recordId, at);
      },
    };
    m.advance(DAY);
    await S.liftIssueHold(m.ctx, log, A, id);
    assert.deepEqual(mem.holds.get(id)!.liftedAt, m.now);
    assert.deepEqual(mem.events, [`putHold ${id}`, `liftHold ${id}`]);
  });

  it("lifting on a deleted account: tombstone, record and children deleted, then the copy lifted", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, id, "chargeback");
    await deleteAccount(m, mem.log);
    const log: TombstoneLog = {
      ...mem.log,
      async liftHold(recordId, at) {
        assert.equal(m.col(C.issues).has(recordId), false, "record gone before the copy is lifted");
        assert.ok(mem.entries.has(`supportIssue__${recordId}`));
        await mem.log.liftHold(recordId, at);
      },
    };
    assert.deepEqual(await S.liftIssueHold(m.ctx, log, A, id), { deleted: true });
    assert.ok(mem.holds.get(id)!.liftedAt instanceof Date);
    assert.deepEqual(ofTrader(m, T.uid), []);
  });
});

describe("SUP-001 Hold out of sync (dashboard)", () => {
  it("detects both disagreements, shows them first and counts them; in-sync pairs are not flagged", async () => {
    const m = memoryContext();
    const { id, other } = await seed(m);
    const third = (await S.talkToPerson(m.ctx, T, { chatId: null, category: "other", summary: "third" })).id;
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, third, "legal_requirement"); // in sync, held
    await S.placeIssueHold(m.ctx, mem.log, A, id, "chargeback");
    issueOf(m, id).holdReason = null; // copy active, record not held
    await S.placeIssueHold(m.ctx, mem.log, A, other, "suspected_fraud");
    mem.holds.delete(other); // record held, no copy
    mem.holds.set("gone", { kind: "supportIssue", holdReason: "chargeback", holdStartedAt: m.now, liftedAt: null });
    const q = await S.listQueue(m.ctx, "all", await mem.log.listHolds());
    const byId = new Map(q.rows.map((r) => [r.id, r]));
    assert.equal(byId.get(id)!.holdSync, "copy active, record not held");
    assert.equal(byId.get(other)!.holdSync, "record held, no active copy");
    assert.equal(byId.get(third)!.holdSync, "in sync");
    assert.equal(byId.get(third)!.holdOutOfSync, false);
    assert.deepEqual(new Set(q.rows.slice(0, 2).map((r) => r.id)), new Set([id, other]), "out-of-sync rows first");
    assert.equal(q.counts.holdsOutOfSync, 2);
    assert.equal(q.counts.activeHoldCopiesWithoutRecord, 1);
    assert.equal((await S.listQueue(m.ctx, "holds", await mem.log.listHolds())).rows.length, 3);
    assert.equal(holdSync({ holdReason: "chargeback" }, { kind: "supportIssue", holdReason: "chargeback", holdStartedAt: m.now, liftedAt: m.now }), "record held, no active copy", "a lifted copy is not active");
    assert.equal(HOLD_OUT_OF_SYNC, "Hold out of sync");
    for (const page of ["app/app/admin/support/page.tsx", "app/app/admin/support/[issueId]/page.tsx"]) assert.match(readFileSync(page, "utf8"), /\{HOLD_OUT_OF_SYNC\}/, page);
    const issuePage = readFileSync("app/app/admin/support/[issueId]/page.tsx", "utf8");
    assert.match(issuePage, /action=\{reapplyHoldAction\}[^>]*label="Re-apply hold"/);
    assert.match(issuePage, /action=\{liftOutOfSyncHoldAction\}/);
  });

  it("re-apply hold resolves both directions, with an audit entry", async () => {
    const m = memoryContext();
    const { id, other } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, id, "chargeback");
    const started = issueOf(m, id).holdStartedAt;
    issueOf(m, id).holdReason = null;
    await S.reapplyIssueHold(m.ctx, mem.log, A, id);
    assert.equal(issueOf(m, id).holdReason, "chargeback");
    assert.deepEqual(issueOf(m, id).holdStartedAt, started);
    assert.ok(!("expireAt" in issueOf(m, id)));
    assert.equal(holdSync(issueOf(m, id) as never, mem.holds.get(id)), "in sync");

    await S.placeIssueHold(m.ctx, mem.log, A, other, "suspected_fraud");
    mem.holds.delete(other);
    await S.reapplyIssueHold(m.ctx, mem.log, A, other);
    assert.deepEqual(mem.holds.get(other), { kind: "supportIssue", holdReason: "suspected_fraud", holdStartedAt: issueOf(m, other).holdStartedAt, liftedAt: null });
    assert.deepEqual(auditActions(m, id).slice(-1), [`${A.email}:re-apply hold`]);
    assert.deepEqual(auditActions(m, other).slice(-1), [`${A.email}:re-apply hold`]);
    await assert.rejects(S.reapplyIssueHold(m.ctx, mem.log, A, id), /in sync/);
    await assert.rejects(S.reapplyIssueHold(m.ctx, mem.log, { kind: "trader", uid: T.uid } as never, id), /support admin/);
  });

  it("lift hold resolves both directions, with an audit entry", async () => {
    const m = memoryContext();
    const { id, other } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, id, "chargeback");
    issueOf(m, id).holdReason = null;
    await S.liftOutOfSyncHold(m.ctx, mem.log, A, id);
    assert.ok(mem.holds.get(id)!.liftedAt instanceof Date, "copy lifted to match the record");
    assert.deepEqual(auditActions(m, id).slice(-1), [`${A.email}:lift hold`]);

    await S.placeIssueHold(m.ctx, mem.log, A, other, "refund_dispute");
    mem.holds.delete(other);
    await S.liftOutOfSyncHold(m.ctx, mem.log, A, other);
    assert.equal(issueOf(m, other).holdReason, null);
    assert.equal(holdSync(issueOf(m, other) as never, mem.holds.get(other)), "in sync");
    assert.deepEqual(auditActions(m, other).slice(-1), [`${A.email}:lift hold`]);
    await assert.rejects(S.liftOutOfSyncHold(m.ctx, mem.log, A, other), /in sync/);
    await assert.rejects(S.liftOutOfSyncHold(m.ctx, mem.log, { kind: "trader", uid: T.uid } as never, other), /support admin/);
  });
});

describe("SUP-001 restore precedence (lib/deletion/redelete)", () => {
  it("1. the record's own tombstone wins: deleted with its children even though the copy and the restored record show a hold", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, id, "chargeback");
    await deleteAccount(m, mem.log);
    const b = backup(m);
    await S.liftIssueHold(m.ctx, mem.log, A, id); // tombstone written, copy lifted
    mem.holds.set(id, { ...mem.holds.get(id)!, liftedAt: null }); // even an active copy loses to the tombstone
    restore(m, b);
    assert.ok(issueOf(m, id).holdReason);
    const run = await redelete(m, mem.log);
    assert.ok(run.issueRecordsDeleted > 0);
    assert.deepEqual(ofTrader(m, T.uid), []);
  });

  it("2. an active copy wins over a restore taken before the hold was placed: cut down again (same shared function) and the hold put back from the copy", async () => {
    const m = memoryContext();
    const { id, other } = await seed(m);
    const mem = memoryLog();
    const b = backup(m); // before the hold
    m.advance(DAY);
    const placed = await S.placeIssueHold(m.ctx, mem.log, A, id, "refund_dispute");
    m.advance(DAY);
    await deleteAccount(m, mem.log);
    restore(m, b);
    assert.equal(issueOf(m, id).holdReason, null, "restored record predates the hold");
    const otherBefore = JSON.stringify(m.col(C.issues).get(other));
    const dry = await redelete(m, mem.log, true);
    assert.equal(dry.accountSteps.support!.holdsReappliedFromCopy, 1);
    const run = await redelete(m, mem.log);
    assert.equal(run.accountSteps.support!.retainedHeldIssues, 1);
    assert.equal(run.accountSteps.support!.holdsReappliedFromCopy, 1);
    assertCutDown(m, id);
    const issue = issueOf(m, id);
    assert.deepEqual([issue.holdReason, issue.holdStartedAt], ["refund_dispute", placed.holdStartedAt]);
    assert.deepEqual(auditActions(m, id).slice(-1), ["system:re-apply hold"]);
    assert.equal(JSON.stringify(m.col(C.issues).get(other)), otherBefore, "another trader untouched");
    const again = m.snapshot();
    await redelete(m, mem.log);
    assert.equal(m.snapshot(), again, "idempotent");
  });

  it("3. a restore taken before the lift on a deleted account: the lifted copy deletes the record and writes its tombstone", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, id, "chargeback");
    await deleteAccount(m, mem.log);
    const b = backup(m);
    await S.liftIssueHold(m.ctx, mem.log, A, id);
    mem.entries.delete(`supportIssue__${id}`); // even without the lift's own tombstone, the lifted copy decides
    restore(m, b);
    assert.ok(issueOf(m, id).holdReason, "restored record still shows the hold");
    const dry = await redelete(m, mem.log, true);
    assert.equal(dry.accountSteps.support!.liftedHoldsDeleted, 1);
    assert.ok(!mem.entries.has(`supportIssue__${id}`), "dry run writes no tombstone");
    const run = await redelete(m, mem.log);
    assert.equal(run.accountSteps.support!.liftedHoldsDeleted, 1);
    assert.deepEqual(ofTrader(m, T.uid), []);
    const t = mem.entries.get(`supportIssue__${id}`)!;
    assert.deepEqual(Object.keys(t).sort(), ["deletedAt", "expireAt", "id", "kind"]);
  });

  it("4. no tombstone for the record and no copy: the restored record's own hold fields count", async () => {
    const m = memoryContext();
    const { id } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, id, "legal_requirement");
    mem.holds.clear(); // a hold placed before copies existed
    await deleteAccount(m, mem.log);
    const b = backup(m);
    restore(m, b);
    const run = await redelete(m, mem.log);
    assert.equal(run.accountSteps.support!.retainedHeldIssues, 1);
    assertCutDown(m, id);
    assert.equal(issueOf(m, id).holdReason, "legal_requirement");
  });

  it("5. live accounts: an active copy puts the hold back on a record restored from before it; a lifted copy takes it off one restored from before the lift", async () => {
    const m = memoryContext();
    const { id, other } = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, other, "chargeback");
    const b = backup(m); // `id` not yet held, `other` held
    await S.placeIssueHold(m.ctx, mem.log, A, id, "suspected_fraud");
    await S.liftIssueHold(m.ctx, mem.log, A, other);
    restore(m, b);
    const dry = await redelete(m, mem.log, true);
    assert.deepEqual([dry.holdsReappliedFromCopy, dry.holdsLiftedFromCopy], [1, 1]);
    assert.equal(issueOf(m, id).holdReason, null, "dry run changes nothing");
    const run = await redelete(m, mem.log);
    assert.deepEqual([run.holdsReappliedFromCopy, run.holdsLiftedFromCopy], [1, 1]);
    assert.equal(issueOf(m, id).holdReason, "suspected_fraud");
    assert.ok(!("expireAt" in issueOf(m, id)));
    assert.equal(issueOf(m, other).holdReason, null);
    assert.deepEqual(auditActions(m, id).slice(-1), ["system:re-apply hold"]);
    assert.deepEqual(auditActions(m, other).slice(-1), ["system:lift hold"]);
    const again = await redelete(m, mem.log);
    assert.deepEqual([again.holdsReappliedFromCopy, again.holdsLiftedFromCopy], [0, 0], "idempotent");
  });

  it("the live deletion path and the script both pass the hold copies to the same shared function", () => {
    assert.match(readFileSync("lib/deletion/server.ts", "utf8"), /deleteSupportUserData\(support, uid, \{ dryRun, holds: await log\.listHolds\(\), log \}\)/);
    assert.match(readFileSync("scripts/redelete-after-restore.mts", "utf8"), /steps: accountDeletionSteps\(log\)/);
    assert.match(readFileSync("lib/deletion/redelete.ts", "utf8"), /deleteAccountData\(accountDeps, t\.uid, \{ dryRun, writeTombstone: false \}\)/);
  });
});
