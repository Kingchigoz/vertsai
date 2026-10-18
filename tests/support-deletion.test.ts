import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import { deleteSupportUserData } from "../lib/support/deletion.ts";
import { deleteAccountData, type AccountDeletionStep } from "../lib/deletion/account.ts";
import { redeleteAfterRestore } from "../lib/deletion/redelete.ts";
import { TOMBSTONE_RETENTION_DAYS, deletionLogDatabaseId, type TombstoneLog } from "../lib/support/deletion-log.ts";
import { SUPPORT_COLLECTION_NAMES, SUPPORT_COLLECTIONS as C } from "../lib/support/model.ts";
import { parseRedeleteArgs, formatSummary } from "../scripts/redelete-after-restore.mts";
import { DAY, admin, memoryContext, memoryLog } from "./helpers/support-memory.ts";

const A = admin();
const T = { uid: "trader-del", email: "trader@example.test" };
const KEEP = { uid: "trader-keep", email: "keep@example.test" };

/** One trader with one held and one unheld issue, a free chat, notes, shares and usage; plus another trader. */
async function seed(m: ReturnType<typeof memoryContext>, log: TombstoneLog = memoryLog().log) {
  const chatA = await S.askSophia(m.ctx, T, { chatId: null, question: "hello there" }, { articles: [] });
  await S.shareTrade(m.ctx, T.uid, { chatId: chatA.chatId }, "tradeA", async () => true);
  const held = await S.talkToPerson(m.ctx, T, { chatId: chatA.chatId, category: "billing question", summary: "I was charged twice" });
  await S.applyAdminOp(m.ctx, A, held.id, { op: "accept" });
  await S.applyAdminOp(m.ctx, A, held.id, { op: "note", text: "internal on held" });
  await S.applyAdminOp(m.ctx, A, held.id, { op: "reply", message: "Looking into it", waitForTrader: false });
  await S.shareTrade(m.ctx, T.uid, { issueId: held.id }, "tradeB", async () => true);
  await S.placeIssueHold(m.ctx, log, A, held.id, "chargeback");
  const unheld = await S.talkToPerson(m.ctx, T, { chatId: null, category: "other", summary: "another thing" });
  await S.applyAdminOp(m.ctx, A, unheld.id, { op: "note", text: "internal on unheld" });
  const free = await S.askSophia(m.ctx, T, { chatId: null, question: "second chat" }, { articles: [] });
  const keep = await S.talkToPerson(m.ctx, KEEP, { chatId: null, category: "other", summary: "not being deleted" });
  return { held: held.id, unheld: unheld.id, freeChat: free.chatId!, heldChat: chatA.chatId!, keep: keep.id };
}

const ofTrader = (m: ReturnType<typeof memoryContext>, uid: string) =>
  SUPPORT_COLLECTION_NAMES.flatMap((c) => m.docs(c).filter((d) => d.uid === uid).map((d) => `${c}:${d.id}`)).sort();

const steps = (m: ReturnType<typeof memoryContext>, calls: string[] = []): AccountDeletionStep[] => [
  { name: "importLearning", run: async (uid, { dryRun }) => (calls.push(`importLearning:${uid}:${dryRun}`), { votes: 0 }) },
  { name: "support", run: async (uid, { dryRun }) => ({ ...(await deleteSupportUserData(m.ctx, uid, { dryRun })) }) },
];

describe("SUP-001 / CR-010 deletion", () => {
  it("account deletion keeps only the cut-down held record (exact set), deletes everything else, touches no one else", async () => {
    const m = memoryContext();
    const ids = await seed(m);
    const otherBefore = JSON.stringify(ofTrader(m, KEEP.uid).map((k) => m.col(k.split(":")[0]!).get(k.split(":")[1]!)));
    const heldMessages = m.docs(C.messages).filter((d) => d.issueId === ids.held).map((d) => `${C.messages}:${d.id}`);
    const heldAudit = m.docs(C.audit).filter((d) => d.issueId === ids.held).map((d) => `${C.audit}:${d.id}`);
    const heldShared = m.docs(C.sharedItems).filter((d) => d.issueId === ids.held).map((d) => `${C.sharedItems}:${d.id}`);
    const heldNotes = m.docs(C.notes).filter((d) => d.issueId === ids.held).map((d) => `${C.notes}:${d.id}`);
    assert.equal(heldNotes.length, 1);
    assert.equal(heldShared.length, 2, "the chat's share joined the issue, plus one shared on the issue");
    const { log, entries } = memoryLog();
    const counts = await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid);
    const expected = [`${C.issues}:${ids.held}`, ...heldMessages, ...heldAudit, ...heldShared, ...heldNotes].sort();
    assert.deepEqual(ofTrader(m, T.uid), expected);
    assert.equal(counts.support!.retainedHeldIssues, 1);
    assert.equal(counts.support!.retainedRecords, expected.length);
    for (const key of expected) {
      const [c, id] = key.split(":") as [string, string];
      const d = m.col(c).get(id)!;
      assert.equal(d.accountDeleted, true, key);
      assert.deepEqual(d.accountDeletedAt, m.now, key);
    }
    assert.deepEqual(m.docs(C.notes).filter((n) => n.uid === T.uid).map((n) => n.issueId), [ids.held], "notes on the held issue kept; notes on the unheld issue deleted (Victoria)");
    assert.equal(m.docs(C.chats).filter((n) => n.uid === T.uid).length, 0);
    assert.equal(m.docs(C.usage).filter((n) => n.uid === T.uid).length, 0);
    assert.equal(JSON.stringify(ofTrader(m, KEEP.uid).map((k) => m.col(k.split(":")[0]!).get(k.split(":")[1]!))), otherBefore, "another trader's records are untouched");
    assert.deepEqual([...entries.values()].map((t) => t.kind), ["account"], "one account tombstone; none for the held record yet");
    assert.deepEqual(await S.listTraderIssues(m.ctx, T.uid), [], "the kept record is not shown as the trader's");
  });

  it("the tombstone is written first: if it fails, nothing is deleted", async () => {
    const m = memoryContext();
    await seed(m);
    const before = m.snapshot();
    const calls: string[] = [];
    await assert.rejects(deleteAccountData({ log: memoryLog({ failWrites: true }).log, steps: steps(m, calls), now: m.ctx.now }, T.uid), /deletion-log unavailable/);
    assert.equal(m.snapshot(), before);
    assert.deepEqual(calls, []);
  });

  it("a dry run writes nothing, tombstone included, and reports the same counts", async () => {
    const m = memoryContext();
    await seed(m);
    const before = m.snapshot();
    const { log, entries } = memoryLog();
    const dry = await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid, { dryRun: true });
    assert.equal(m.snapshot(), before);
    assert.equal(entries.size, 0);
    const live = await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid);
    assert.deepEqual(dry, live);
    const again = await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid);
    assert.equal(again.support!.deleted, 0, "idempotent");
  });

  it("every tombstone on every path is exactly {kind, uid|id, deletedAt, expireAt = deletedAt + 42d}", async () => {
    assert.equal(TOMBSTONE_RETENTION_DAYS, 42);
    const m = memoryContext();
    const ids = await seed(m);
    const { log, entries } = memoryLog();
    await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid);
    m.advance(3 * DAY);
    await S.liftIssueHold(m.ctx, log, A, ids.held);
    const all = [...entries.values()];
    assert.deepEqual(all.map((t) => t.kind).sort(), ["account", "supportIssue"]);
    for (const t of all) {
      assert.deepEqual(Object.keys(t).sort(), t.kind === "account" ? ["deletedAt", "expireAt", "kind", "uid"] : ["deletedAt", "expireAt", "id", "kind"]);
      assert.equal(t.expireAt.getTime() - t.deletedAt.getTime(), 42 * DAY);
      assert.ok(!JSON.stringify(t).includes("@"), "no email");
    }
  });

  it("lifting the hold on the deleted account deletes the record and all its children, with a tombstone; no TTL recompute", async () => {
    const m = memoryContext();
    const ids = await seed(m);
    const { log, entries } = memoryLog();
    await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid);
    await assert.rejects(S.liftIssueHold(m.ctx, log, { kind: "trader", uid: T.uid } as never, ids.held));
    assert.ok(ofTrader(m, T.uid).length > 0);
    const r = await S.liftIssueHold(m.ctx, log, A, ids.held);
    assert.deepEqual(r, { deleted: true });
    assert.deepEqual(ofTrader(m, T.uid), []);
    assert.ok(entries.has(`supportIssue__${ids.held}`));
  });

  it("re-delete after restore: held stays (count reported), unheld deleted; second run changes nothing; dry run writes nothing", async () => {
    const m = memoryContext();
    const ids = await seed(m);
    const backup = structuredClone([...m.data].map(([c, d]) => [c, [...d]] as const));
    const { log } = memoryLog();
    await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid);
    const afterDelete = m.snapshot();
    for (const [c, docs] of backup) m.data.set(c, new Map(structuredClone(docs)));
    assert.ok(m.col(C.issues).has(ids.unheld), "restore brought the unheld issue back");
    const restored = m.snapshot();
    const dry = await redeleteAfterRestore({ log, support: m.ctx, steps: steps(m) }, { dryRun: true });
    assert.equal(m.snapshot(), restored, "dry run writes nothing");
    assert.equal(dry.accountSteps.support!.retainedHeldIssues, 1);
    const run1 = await redeleteAfterRestore({ log, support: m.ctx, steps: steps(m) }, { dryRun: false });
    assert.equal(run1.accountTombstones, 1);
    assert.equal(run1.accountSteps.support!.retainedHeldIssues, 1);
    assert.ok(!m.col(C.issues).has(ids.unheld));
    assert.ok(m.col(C.issues).has(ids.held));
    assert.equal(m.snapshot(), afterDelete, "same records as right after the original deletion");
    const before2 = m.snapshot();
    const run2 = await redeleteAfterRestore({ log, support: m.ctx, steps: steps(m) }, { dryRun: false });
    assert.equal(m.snapshot(), before2, "second run changes nothing");
    assert.equal(run2.accountSteps.support!.deleted, 0);
  });

  it("re-delete: a record tombstone wins over a restored copy that still shows the hold", async () => {
    const m = memoryContext();
    const ids = await seed(m);
    const { log } = memoryLog();
    await deleteAccountData({ log, steps: steps(m), now: m.ctx.now }, T.uid);
    const backup = structuredClone([...m.data].map(([c, d]) => [c, [...d]] as const));
    await S.liftIssueHold(m.ctx, log, A, ids.held);
    for (const [c, docs] of backup) m.data.set(c, new Map(structuredClone(docs)));
    assert.ok(m.col(C.issues).get(ids.held)!.holdReason, "restored copy predates the lift");
    const run = await redeleteAfterRestore({ log, support: m.ctx, steps: steps(m) }, { dryRun: false });
    assert.ok(run.issueRecordsDeleted > 0);
    assert.deepEqual(ofTrader(m, T.uid), []);
  });

  it("re-delete reports records TTL will remove (past expireAt) as counts only", async () => {
    const m = memoryContext();
    const i = await S.talkToPerson(m.ctx, KEEP, { chatId: null, category: "other", summary: "ttl case" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "accept" });
    await S.applyAdminOp(m.ctx, A, i.id, { op: "markFixed", kingApproved: true, reference: "King via Whisky" });
    m.advance(31 * DAY);
    const run = await redeleteAfterRestore({ log: memoryLog().log, support: m.ctx, steps: steps(m) }, { dryRun: false });
    assert.equal(run.expiredAwaitingTtl[C.issues], 1);
    assert.ok(m.col(C.issues).has(i.id), "left for TTL, not deleted by the script");
    const line = formatSummary("vertsai-dev", run);
    for (const secret of [i.id, KEEP.uid, KEEP.email]) assert.ok(!line.includes(secret), "summary has no ids or personal data");
  });

  it("the script refuses without --project, or when the environment points elsewhere; it never defaults", () => {
    for (const argv of [[], ["--dry-run"], ["--project"], ["--project", "--dry-run"], ["--project", "p", "--yes"], ["p", "--project", "--dry-run"]]) {
      assert.throws(() => parseRedeleteArgs(argv, { FIREBASE_PROJECT_ID: "p" }), /Expected --project/);
    }
    assert.throws(() => parseRedeleteArgs(["--project", "p", "--delete"], { FIREBASE_PROJECT_ID: "other" }), /must equal --project/);
    assert.throws(() => parseRedeleteArgs(["--project", "p", "--delete"], {}), /must equal --project/);
    assert.deepEqual(parseRedeleteArgs(["--project", "p", "--dry-run"], { FIREBASE_PROJECT_ID: "p" }), { projectId: "p", dryRun: true });
    const run = spawnSync(process.execPath, ["--conditions=react-server", "--experimental-transform-types", "scripts/redelete-after-restore.mts"], { encoding: "utf8", env: { PATH: process.env.PATH } as unknown as NodeJS.ProcessEnv });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /Expected --project/);
    assert.equal(run.stdout, "");
  });

  it("the script reuses the live deletion steps and the deletion-log database is config with a default", () => {
    const script = readFileSync("scripts/redelete-after-restore.mts", "utf8");
    assert.match(script, /accountDeletionSteps/);
    assert.match(readFileSync("lib/deletion/redelete.ts", "utf8"), /deleteAccountData\(accountDeps, t\.uid, \{ dryRun, writeTombstone: false \}\)/);
    assert.equal(deletionLogDatabaseId({}), "deletion-log");
    assert.equal(deletionLogDatabaseId({ DELETION_LOG_DATABASE_ID: " other-log " }), "other-log");
  });

  it("the runbook carries the restore step, the held-record rules and the email checks", () => {
    const doc = readFileSync("docs/runbooks/account-deletion-request.md", "utf8");
    assert.match(doc, /After any restore, run the re-delete script before reopening traffic/);
    assert.match(doc, /scripts\/redelete-after-restore\.mts --project PROJECT_ID --dry-run/);
    assert.match(doc, /42 days/);
    assert.match(doc, /weekly backups are kept 35 days and point-in-time recovery 7 days/);
    assert.match(doc, /nothing is released or deleted until the email they wrote from matches the account's sign-in email/);
    assert.match(doc, /subject contains "Privacy Officer" is a privacy request/);
    assert.match(doc, /the internal notes on that issue are kept/);
    assert.match(doc, /including internal notes on issues that are not held/);
    // F1 (Nora G8): export holds/ and record the count BEFORE any restore; step 3 lists both hold counts.
    const exportAt = doc.search(/Before any restore of the main database, export the deletion-log hold copies and record their count/);
    assert.ok(exportAt >= 0, "export step present");
    assert.ok(exportAt < doc.indexOf("After any restore, run the re-delete script"), "export comes before the restore steps");
    assert.match(doc, /--database=deletion-log --collection-ids=holds/);
    assert.match(doc, /number of documents in `holds\/`/);
    assert.match(doc, /`holdCopies`; it must equal that count/);
    const step3 = doc.split("\n").find((l) => l.startsWith("3. "))!;
    assert.match(step3, /`holdsReappliedFromCopy`/);
    assert.match(step3, /`liftedHoldsDeleted`/);
    assert.match(doc, /`accountSteps\.support\.holdsReappliedFromCopy` and `accountSteps\.support\.liftedHoldsDeleted`/);
    assert.ok(!new RegExp(`\\b${100 + 5}\\b`).test(doc), "no superseded retention figure");
  });
});
