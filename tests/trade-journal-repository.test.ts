import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, it } from "node:test";
import ts from "typescript";
import * as journal from "../lib/trading/trade-journal.ts";
import { isExactInstant } from "../lib/trading/executions.ts";

const PARENT = "users/owner/trades/trade-1";
const JOURNAL = `${PARENT}/journal/content`;
const ACCOUNT = "users/owner/accounts/account-1";
const input = (over: Record<string, unknown> = {}) => ({ preTrade: "Plan", duringTrade: "", postTrade: "", keyTakeaway: null, expectedRevision: null, ...over });
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Transaction retry/version boundary, without live credentials or database. */
function harness() {
  const store = new Map<string, Record<string, unknown>>([
    [PARENT, { revision: 3, accountId: "account-1", currency: "CAD", enrichedProof: "verified" }],
    [ACCOUNT, { currency: "CAD", performanceMutation: 4 }],
    ["users/foreign/trades/trade-foreign", { revision: 1, accountId: "secret" }],
  ]);
  const versions = new Map<string, number>();
  const reads: string[] = []; const writes: string[] = []; const verified: string[] = [];
  let beforeCommit: (() => void) | null = null;
  let verifyFailure = false;
  function put(path: string, data?: Record<string, unknown>) {
    if (data) store.set(path, structuredClone(data)); else store.delete(path);
    versions.set(path, (versions.get(path) ?? 0) + 1);
  }
  function snapshot(path: string) {
    reads.push(path);
    return { id: path.split("/").at(-1), exists: store.has(path), data: () => structuredClone(store.get(path)) };
  }
  function ref(path: string): { path: string; collection: (id: string) => ReturnType<typeof ref>; doc: (id: string) => ReturnType<typeof ref>; get: () => Promise<ReturnType<typeof snapshot>> } {
    return { path, collection: (id) => ref(`${path}/${id}`), doc: (id) => ref(`${path}/${id}`), get: async () => snapshot(path) };
  }
  const db = {
    collection: (id: string) => ref(id),
    async runTransaction<T>(callback: (transaction: object) => Promise<T>): Promise<T> {
      for (let attempt = 0; attempt < 5; attempt++) {
        const seen = new Map<string, number>(); const pending: { path: string; data?: Record<string, unknown>; create?: boolean }[] = [];
        const transaction = {
          async get(reference: { path: string }) {
            assert.equal(pending.length, 0, "all reads precede writes");
            seen.set(reference.path, versions.get(reference.path) ?? 0); return snapshot(reference.path);
          },
          create(reference: { path: string }, data: Record<string, unknown>) { pending.push({ path: reference.path, data: plain(data), create: true }); },
          set(reference: { path: string }, data: Record<string, unknown>) { pending.push({ path: reference.path, data: plain(data) }); },
          delete(reference: { path: string }) { pending.push({ path: reference.path }); },
        };
        const result = await callback(transaction);
        const race = beforeCommit; beforeCommit = null; race?.();
        if ([...seen].some(([path, version]) => (versions.get(path) ?? 0) !== version)) continue;
        for (const change of pending) {
          if (change.create) assert.equal(store.has(change.path), false);
          put(change.path, change.data); writes.push(change.path);
        }
        return result;
      }
      throw new Error("Too many transaction retries");
    },
  };
  async function verify(uid: string, id: string, transaction?: { get: (reference: { path: string }) => Promise<ReturnType<typeof snapshot>> }) {
    verified.push(`${uid}/${id}`);
    const parentRef = ref(`users/${uid}/trades/${id}`);
    const parent = transaction ? await transaction.get(parentRef) : await parentRef.get();
    if (!parent.exists) return null;
    const data = parent.data()!;
    const accountRef = ref(`users/${uid}/accounts/${data.accountId}`);
    const account = transaction ? await transaction.get(accountRef) : await accountRef.get();
    if (!account.exists || data.currency !== account.data()!.currency || verifyFailure) throw new Error("Verified trade integrity failure");
    return data;
  }
  const exports: Record<string, unknown> = {};
  const output = ts.transpileModule(readFileSync(new URL("../lib/firestore/trade-journals.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(output, { exports, require: (name: string) => {
    switch (name) {
      case "server-only": return {};
      case "@/lib/firestore/admin": return { getAdminDb: () => db };
      case "@/lib/firestore/trades": return { getTrade: (uid: string, id: string) => verify(uid, id), verifyTradeParentInTransaction: verify };
      case "@/lib/trading/executions": return { isExactInstant };
      case "@/lib/trading/trade-journal": return journal;
      default: throw new Error(`Unexpected import ${name}`);
    }
  } });
  return { repo: exports as unknown as typeof import("../lib/firestore/trade-journals.ts"), store, db, reads, writes, verified, put,
    race(callback: () => void) { beforeCommit = callback; }, failVerification() { verifyFailure = true; } };
}

describe("independent journal repository", () => {
  it("returns empty defaults without persisting or reading another user's document", async () => {
    const h = harness();
    assert.deepEqual(plain(await h.repo.getTradeJournal("owner", "trade-1")), journal.emptyTradeJournal());
    assert.equal(h.writes.length, 0);
    await assert.rejects(h.repo.getTradeJournal("owner", "trade-foreign"), h.repo.JournalParentMissingError);
    assert.ok(!h.reads.some((path) => path.startsWith("users/foreign")));
  });
  it("reuses only the matching trusted same-request parent on server render", async () => {
    const h = harness();
    await h.repo.getTradeJournal("owner", "trade-1", { id: "trade-1" } as import("../lib/trading/trades.ts").Trade);
    assert.deepEqual(h.reads, [JOURNAL]);
    await assert.rejects(h.repo.getTradeJournal("owner", "trade-1", { id: "different" } as import("../lib/trading/trades.ts").Trade), h.repo.JournalParentMissingError);
  });
  it("creates, updates all four fields atomically, clears blank text and preserves createdAt", async () => {
    const h = harness(); const parent = structuredClone(h.store.get(PARENT)); const account = structuredClone(h.store.get(ACCOUNT));
    const first = await h.repo.saveTradeJournal("owner", "trade-1", input({ preTrade: "  Plan  ", duringTrade: "Open", keyTakeaway: "Observe" }));
    assert.equal(first.revision, 1); assert.equal(first.preTrade, "Plan"); assert.equal(first.createdAt, first.updatedAt);
    const second = await h.repo.saveTradeJournal("owner", "trade-1", input({ preTrade: " \n", duringTrade: null, postTrade: "Done", expectedRevision: 1 }));
    assert.equal(second.revision, 2); assert.equal(second.createdAt, first.createdAt);
    assert.equal(second.preTrade, null); assert.equal(second.duringTrade, null); assert.equal(second.keyTakeaway, null);
    assert.deepEqual(h.writes, [JOURNAL, JOURNAL]);
    assert.deepEqual(h.store.get(PARENT), parent); assert.deepEqual(h.store.get(ACCOUNT), account);
    assert.ok(h.verified.length >= 2);
  });
  it("returns current revision/text on create, stale-update and missing-document conflicts", async () => {
    const h = harness();
    await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input({ expectedRevision: 2 })), (error: unknown) => {
      assert.ok(error instanceof h.repo.JournalConflictError); assert.equal(error.current.revision, null); return true;
    });
    await h.repo.saveTradeJournal("owner", "trade-1", input());
    for (const expectedRevision of [null, 2]) await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input({ preTrade: "Do not overwrite", expectedRevision })), (error: unknown) => {
      assert.ok(error instanceof h.repo.JournalConflictError); assert.equal(error.current.revision, 1); assert.equal(error.current.preTrade, "Plan"); return true;
    });
    assert.equal(h.writes.length, 1);
  });
  it("refuses forged fields, unsafe identifiers, foreign parents and corrupt owned-account/enriched proof", async () => {
    const h = harness();
    for (const over of [{ uid: "foreign" }, { revision: 5 }, { updatedAt: "forged" }, { accountId: "secret" }, { preTrade: " ".repeat(1_001) }]) {
      await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input(over)), h.repo.MalformedTradeJournalError);
    }
    for (const id of ["../foreign", "trade-foreign", "", "a/b"]) await assert.rejects(h.repo.saveTradeJournal("owner", id, input()), h.repo.JournalParentMissingError);
    h.put(PARENT, { revision: 3, accountId: "secret", currency: "CAD" });
    await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input()), /integrity/);
    h.put(PARENT, { revision: 3, accountId: "account-1", currency: "CAD" }); h.failVerification();
    await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input()), /integrity/);
    assert.equal(h.writes.length, 0);
  });
  it("refuses malformed persisted fields and revision exhaustion", async () => {
    const h = harness(); const first = await h.repo.saveTradeJournal("owner", "trade-1", input());
    for (const over of [{ schemaVersion: 2 }, { preTrade: "x".repeat(1_001) }, { preTrade: 5 }, { revision: 0 }, { createdAt: "yesterday" }, { updatedAt: "2020-01-01T00:00:00Z" }, { uid: "owner" }]) {
      h.put(JOURNAL, { ...first, ...over }); await assert.rejects(h.repo.getTradeJournal("owner", "trade-1"), h.repo.MalformedTradeJournalError);
    }
    h.put(JOURNAL, { ...first, revision: Number.MAX_SAFE_INTEGER });
    await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input({ expectedRevision: Number.MAX_SAFE_INTEGER })), h.repo.JournalConflictError);
  });
  it("retries a concurrent journal edit then reports a conflict instead of overwriting", async () => {
    const h = harness(); const first = await h.repo.saveTradeJournal("owner", "trade-1", input());
    h.race(() => h.put(JOURNAL, { ...first, preTrade: "Other tab", revision: 2 }));
    await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input({ preTrade: "Local draft", expectedRevision: 1 })), (error: unknown) => {
      assert.ok(error instanceof h.repo.JournalConflictError); assert.equal(error.current.revision, 2); return true;
    });
    assert.equal(h.store.get(JOURNAL)!.preTrade, "Other tab");
  });
  it("cannot recreate a journal when parent deletion wins the race", async () => {
    const h = harness();
    h.race(() => { h.put(PARENT); h.put(JOURNAL); });
    await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input()), h.repo.JournalParentMissingError);
    assert.equal(h.store.has(JOURNAL), false); assert.equal(h.writes.length, 0);
  });
  it("deletes the journal in the parent's existing deletion transaction after save wins", async () => {
    const h = harness(); await h.repo.saveTradeJournal("owner", "trade-1", input());
    await h.db.runTransaction(async (transaction: object) => {
      const tx = transaction as unknown as FirebaseFirestore.Transaction;
      h.repo.deleteTradeJournalInTransaction(tx, "owner", "trade-1");
      tx.delete({ path: PARENT } as FirebaseFirestore.DocumentReference);
    });
    assert.equal(h.store.has(PARENT), false); assert.equal(h.store.has(JOURNAL), false);
    await assert.rejects(h.repo.saveTradeJournal("owner", "trade-1", input()), h.repo.JournalParentMissingError);
  });
});

function actionHarness(signedIn = true) {
  const h = harness();
  const revalidated: string[] = [];
  const sessionCalls: string[] = [];
  const exports: Record<string, unknown> = {};
  const output = ts.transpileModule(readFileSync(new URL("../app/app/trades/[tradeId]/journal-actions.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(output, { exports, require: (name: string) => {
    switch (name) {
      case "next/cache": return { revalidatePath: (path: string) => revalidated.push(path) };
      case "@/lib/auth/session": return { getSessionUser: async () => { sessionCalls.push("verified"); return signedIn ? { uid: "owner" } : null; } };
      case "@/lib/billing/access": return { paidAccessRefusal: async () => null };
      case "@/lib/firestore/trade-journals": return h.repo;
      case "@/lib/trading/trade-journal": return journal;
      default: throw new Error(`Unexpected import ${name}`);
    }
  } });
  return { ...h, actions: exports as unknown as typeof import("../app/app/trades/[tradeId]/journal-actions.ts"), revalidated, sessionCalls };
}

describe("journal action authentication and result boundary", () => {
  it("refuses unauthenticated reads and writes without reaching Firestore", async () => {
    const h = actionHarness(false);
    assert.equal((await h.actions.loadJournalAction("trade-1")).status, "unavailable");
    assert.equal((await h.actions.saveJournalAction("trade-1", input())).status, "unavailable");
    assert.equal(h.reads.length, 0); assert.equal(h.writes.length, 0); assert.equal(h.sessionCalls.length, 2);
  });
  it("rejects forged owner/timestamps and overlong raw text before reaching the repository", async () => {
    const h = actionHarness();
    for (const over of [{ uid: "foreign" }, { createdAt: "forged" }, { postTrade: " ".repeat(1_001) }]) {
      assert.equal((await h.actions.saveJournalAction("trade-1", input(over))).status, "invalid");
    }
    assert.equal(h.reads.length, 0); assert.equal(h.writes.length, 0);
  });
  it("uses the verified owner and revalidates only after a successful save", async () => {
    const h = actionHarness();
    const first = await h.actions.saveJournalAction("trade-1", input());
    assert.equal(first.status, "saved"); assert.deepEqual(h.revalidated, ["/app/trades/trade-1"]);
    const conflict = await h.actions.saveJournalAction("trade-1", input());
    assert.equal(conflict.status, "conflict");
    assert.ok(conflict.status === "conflict" && conflict.current.revision === 1);
    assert.equal(h.revalidated.length, 1);
    assert.ok(h.reads.every((path) => path.startsWith("users/owner/")));
  });
  it("gives the same unavailable result for foreign and missing parent IDs", async () => {
    const h = actionHarness();
    assert.deepEqual(plain(await h.actions.loadJournalAction("trade-foreign")), plain(await h.actions.loadJournalAction("missing")));
    assert.deepEqual(plain(await h.actions.saveJournalAction("trade-foreign", input())), plain(await h.actions.saveJournalAction("missing", input())));
  });
});
