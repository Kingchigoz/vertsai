import { describe, it } from "node:test";
import assert from "node:assert/strict";

import * as S from "../lib/support/service.ts";
import * as queuePage from "../lib/support/queue-page.ts";
import * as queueCounts from "../lib/support/queue-counts.ts";
import * as model from "../lib/support/model.ts";
import type { SupportDoc, SupportStore } from "../lib/support/store.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { DAY, admin, memoryContext, memoryLog } from "./helpers/support-memory.ts";

const C = model.SUPPORT_COLLECTIONS;
const nullable = ["resolvedAt", "ownerEmail", "holdReviewedAt"] as const;
const trader = { uid: "fields-trader", email: null };

/** Exercise the real adapter's full-set/stripUndefined path without loading Firebase. */
function fixture() {
  const m = memoryContext();
  const written: SupportDoc[] = [];
  const ref = (collection: string, id: string) => ({ collection, id });
  const db = {
    collection(collection: string) {
      return {
        doc: (id: string) => ref(collection, id),
        where: (field: string, _op: string, value: string) => ({ collection, field, value }),
      };
    },
    async runTransaction(work: (tx: unknown) => Promise<unknown>) {
      return m.store.run((tx) => work({
        async get(r: { collection: model.SupportCollection; id?: string; field?: string; value?: string }) {
          if (r.id) {
            const doc = await tx.get(r.collection, r.id);
            return { id: r.id, exists: !!doc, data: () => doc };
          }
          const docs = await tx.where(r.collection, r.field!, r.value!);
          return { docs: docs.map((doc) => ({ id: doc.id, data: () => doc })) };
        },
        set(r: { collection: model.SupportCollection; id: string }, data: Record<string, unknown>) {
          const doc = { ...data, id: r.id };
          if (r.collection === C.issues) written.push(doc);
          tx.set(r.collection, doc);
        },
        delete(r: { collection: model.SupportCollection; id: string }) { tx.delete(r.collection, r.id); },
      }));
    },
  };
  const mod = loadLearningAction("lib/support/firestore-store.ts", {
    "server-only": {},
    "firebase-admin/firestore": { Timestamp: class {}, Filter: {}, FieldPath: {} },
    "@/lib/firestore/admin": { getAdminDb: () => assert.fail("no Firebase initialisation") },
    "./queue-page.ts": queuePage,
    "./queue-counts.ts": queueCounts,
    "./model.ts": model,
  }) as unknown as typeof import("../lib/support/firestore-store.ts");
  const rawWritten: SupportDoc[] = [];
  const adapter = mod.firestoreSupportStore(db as never);
  const store: SupportStore = { ...adapter, run: (work) => adapter.run((tx) => work({ ...tx,
    set(collection, doc) {
      if (collection === C.issues) rawWritten.push(structuredClone(doc));
      tx.set(collection, doc);
    },
  })) };
  return { ...m, ctx: { ...m.ctx, store }, written, rawWritten, toFirestoreDoc: mod.toFirestoreDoc };
}

function assertFields(doc: object) {
  for (const field of nullable) {
    assert.ok(Object.hasOwn(doc, field), `${field} must be present`);
    assert.notEqual((doc as SupportDoc)[field], undefined, `${field} must survive stripUndefined`);
  }
}

function assertCreated(doc: SupportDoc | Record<string, unknown>) {
  for (const field of nullable) {
    assert.ok(Object.hasOwn(doc, field), `${field} must be an own property before adapter defaults`);
    assert.equal(doc[field], null, `${field} must be explicitly null on creation`);
  }
  for (const [field, value] of Object.entries(doc)) assert.notEqual(value, undefined, `undefined issue field: ${field}`);
  assert.ok(Object.hasOwn(doc, "privacyRequest"));
  assert.equal(typeof doc.privacyRequest, "boolean", "every create path writes an explicit privacy boolean");
  assert.equal(doc.privacyDueAt instanceof Date, doc.privacyRequest);
  if (doc.category === model.PRIVACY_REQUEST) {
    assert.equal(doc.privacyRequest, true);
    assert.equal((doc.deadlineAt as Date).getTime(), (doc.privacyDueAt as Date).getTime());
  }
  if (doc.privacyRequest) assert.ok((doc.deadlineAt as Date) <= (doc.privacyDueAt as Date));
}

describe("support issue nullable query fields", () => {
  it("all four creation paths preserve explicit nulls and boolean privacyRequest in raw and Firestore documents", async (t) => {
    for (const chat of [false, true]) {
      for (const path of ["form", "privacy form", "critical security", "critical payment", "critical login", "privacy Sophia", "critical privacy Sophia"]) {
        await t.test(`${path}, ${chat ? "chat handoff" : "no chat"}: explicit nulls on creation and later full sets`, async () => {
          const m = fixture();
          const chatId = chat ? (await S.askSophia(m.ctx, trader, { chatId: null, question: "How does this work?" }, { articles: [] })).chatId : null;
          let issueId: string;
          if (path === "form" || path === "privacy form") {
            const issue = await S.talkToPerson(m.ctx, trader, { chatId, category: path === "form" ? "other" : "privacy_request", summary: path === "form" ? "Please help me" : "Please delete my data" });
            assertFields(issue); // The service itself must supply nulls, before adapter defaults.
            issueId = issue.id;
          } else {
            const questions: Record<string, string> = {
              "critical security": "Someone hacked my account",
              "critical payment": "My payment failed",
              "critical login": "I am locked out of my account",
              "privacy Sophia": "Please send me a copy of my personal data",
              "critical privacy Sophia": "Someone hacked my account, put me through to your privacy officer",
            };
            const result = await S.askSophia(m.ctx, trader, { chatId, question: questions[path] }, { articles: [], rephrase: async () => assert.fail("no model call") });
            assert.ok(result.issueId, "handoff created a new issue");
            issueId = result.issueId;
            assert.equal(m.written[0]!.urgent, path.startsWith("critical"));
            assert.equal(m.written[0]!.privacyRequest, path.includes("privacy"));
          }
          assert.equal(m.docs(C.issues).length, 1);
          assert.equal(m.rawWritten.length, 1);
          assertCreated(m.rawWritten[0]!); // Catches an omitted service field even if clean defaults it.
          assertCreated(m.toFirestoreDoc(C.issues, m.rawWritten[0]!));
          assertCreated(m.written[0]!); // The actual adapter transaction write shape too.
          for (const field of nullable) assert.equal(m.col(C.issues).get(issueId)![field], null);
          await S.applyAdminOp(m.ctx, admin(), issueId, { op: "accept" });
          const { log } = memoryLog();
          await S.placeIssueHold(m.ctx, log, admin(), issueId, "chargeback");
          await S.liftIssueHold(m.ctx, log, admin(), issueId);
          await S.applyAdminOp(m.ctx, admin(), issueId, { op: "reply", message: "Please reply", waitForTrader: true });
          m.advance(15 * DAY);
          await S.traderIssueView(m.ctx, trader.uid, issueId); // auto-resolution full set
          assert.ok(m.col(C.issues).get(issueId)!.resolvedAt instanceof Date);
          await S.traderReplyToIssue(m.ctx, trader.uid, issueId, "Here is my reply"); // reopen full set
          assert.equal(m.col(C.issues).get(issueId)!.resolvedAt, null);
          assert.equal(m.col(C.issues).get(issueId)!.ownerEmail, admin().email);
          assert.equal(m.col(C.issues).get(issueId)!.holdReviewedAt, null);
          m.written.forEach(assertFields);
        });
      }
    }

  });

  it("a later full set cannot strip nullable query fields when given undefined", async () => {
    const m = fixture();
    await m.ctx.store.run(async (tx) => tx.set(C.issues, { id: "later-set", resolvedAt: undefined, ownerEmail: undefined, holdReviewedAt: undefined }));
    const doc = m.col(C.issues).get("later-set")!;
    assertFields(doc);
    for (const field of nullable) assert.equal(doc[field], null);
  });
});
