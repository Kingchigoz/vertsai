import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import { HELD_ISSUE_KEPT_CHILDREN, deleteSupportUserData } from "../lib/support/deletion.ts";
import { deleteAccountData, type AccountDeletionStep } from "../lib/deletion/account.ts";
import { redeleteAfterRestore } from "../lib/deletion/redelete.ts";
import type { TombstoneLog } from "../lib/support/deletion-log.ts";
import { SUPPORT_COLLECTIONS as C } from "../lib/support/model.ts";
import { DAY, admin, memoryContext, memoryLog } from "./helpers/support-memory.ts";

/** Victoria's ruling on open question 7: internal notes on a HELD issue are kept at account deletion. */
const A = admin();
const T = { uid: "trader-notes", email: "trader@example.test" };
type Mem = ReturnType<typeof memoryContext>;

const steps = (m: Mem, log: TombstoneLog): AccountDeletionStep[] => [
  { name: "support", run: async (uid, { dryRun }) => ({ ...(await deleteSupportUserData(m.ctx, uid, { dryRun, holds: await log.listHolds(), log })) }) },
];
const deleteAccount = (m: Mem, log: TombstoneLog) => deleteAccountData({ log, steps: steps(m, log), now: m.ctx.now }, T.uid);
const redelete = (m: Mem, log: TombstoneLog) => redeleteAfterRestore({ log, support: m.ctx, steps: steps(m, log) }, { dryRun: false });
const notesOf = (m: Mem, issueId: string) => m.docs(C.notes).filter((n) => n.issueId === issueId);
const backup = (m: Mem) => structuredClone([...m.data].map(([c, d]) => [c, [...d]] as const));
const restore = (m: Mem, b: ReturnType<typeof backup>) => {
  m.data.clear();
  for (const [c, docs] of b) m.data.set(c, new Map(structuredClone(docs)));
};

async function seed(m: Mem) {
  const held = await S.talkToPerson(m.ctx, T, { chatId: null, category: "billing question", summary: "chargeback case" });
  const other = await S.talkToPerson(m.ctx, T, { chatId: null, category: "other", summary: "not held" });
  for (const id of [held.id, other.id]) {
    await S.applyAdminOp(m.ctx, A, id, { op: "note", text: `evidence for ${id}` });
    await S.applyAdminOp(m.ctx, A, id, { op: "note", text: `second note for ${id}` });
  }
  return { held: held.id, other: other.id };
}

describe("SUP-001 internal notes on held issues (Victoria)", () => {
  it("notes on a held issue survive account deletion (accountDeleted, no expireAt); notes on a non-held issue are deleted", async () => {
    assert.ok(HELD_ISSUE_KEPT_CHILDREN.includes(C.notes));
    const m = memoryContext();
    const ids = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, ids.held, "chargeback");
    await deleteAccount(m, mem.log);
    const kept = notesOf(m, ids.held);
    assert.equal(kept.length, 2);
    for (const n of kept) {
      assert.equal(n.accountDeleted, true);
      assert.ok(!("expireAt" in n), "follows the hold: no expireAt");
    }
    assert.equal(notesOf(m, ids.other).length, 0);
    assert.equal(m.col(C.issues).has(ids.other), false);
  });

  it("lifting the hold deletes the kept notes with the record and writes the 42-day tombstone", async () => {
    const m = memoryContext();
    const ids = await seed(m);
    const mem = memoryLog();
    await S.placeIssueHold(m.ctx, mem.log, A, ids.held, "refund_dispute");
    await deleteAccount(m, mem.log);
    m.advance(3 * DAY);
    await S.liftIssueHold(m.ctx, mem.log, A, ids.held);
    assert.equal(notesOf(m, ids.held).length, 0);
    const t = mem.entries.get(`supportIssue__${ids.held}`)!;
    assert.equal(t.expireAt.getTime() - t.deletedAt.getTime(), 42 * DAY);
  });

  it("re-delete: an active hold copy keeps the held issue's notes (even from a restore before the hold); restored non-held notes are deleted again", async () => {
    const m = memoryContext();
    const ids = await seed(m);
    const mem = memoryLog();
    const b = backup(m); // before the hold
    await S.placeIssueHold(m.ctx, mem.log, A, ids.held, "suspected_fraud");
    await deleteAccount(m, mem.log);
    restore(m, b);
    assert.equal(notesOf(m, ids.other).length, 2, "the restore brought the non-held notes back");
    await redelete(m, mem.log);
    assert.equal(notesOf(m, ids.held).length, 2);
    for (const n of notesOf(m, ids.held)) assert.equal(n.accountDeleted, true);
    assert.equal(notesOf(m, ids.other).length, 0);
  });

  it("re-delete: a lifted hold copy, or the record's tombstone, deletes the restored notes with the record", async () => {
    for (const how of ["lifted copy", "tombstone"] as const) {
      const m = memoryContext();
      const ids = await seed(m);
      const mem = memoryLog();
      await S.placeIssueHold(m.ctx, mem.log, A, ids.held, "chargeback");
      await deleteAccount(m, mem.log);
      const b = backup(m);
      await S.liftIssueHold(m.ctx, mem.log, A, ids.held);
      if (how === "lifted copy") mem.entries.delete(`supportIssue__${ids.held}`);
      restore(m, b);
      assert.equal(notesOf(m, ids.held).length, 2, `${how}: restored notes are back`);
      await redelete(m, mem.log);
      assert.equal(notesOf(m, ids.held).length, 0, `${how}: notes deleted again`);
      assert.equal(m.col(C.issues).has(ids.held), false);
      assert.ok(mem.entries.has(`supportIssue__${ids.held}`), `${how}: tombstone present`);
    }
  });

  it("notes stay admin-only: traders can never read them (Firestore rules) and trader views never include them", async () => {
    assert.match(readFileSync("firestore.rules", "utf8"), /match \/supportNotes\/\{\w+\} \{\s*allow read, write: if false;\s*\}/);
    const m = memoryContext();
    const ids = await seed(m);
    const view = JSON.stringify(await S.traderIssueView(m.ctx, T.uid, ids.held));
    assert.ok(!view.includes("evidence for"), "notes never reach a trader view");
  });
});
