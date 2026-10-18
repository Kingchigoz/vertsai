import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInThisContext } from "node:vm";
import ts from "typescript";

import { deleteAccountData } from "../lib/deletion/account.ts";
import { buildAccountDeletionSteps } from "../lib/deletion/steps.ts";
import { cancelSubscriptionsForDeletion, DELETION_CANCEL_STATUSES, type StripeDeletionClient } from "../lib/deletion/stripe.ts";
import { deleteUserAuth, deleteUserStorage } from "../lib/deletion/user-data.ts";
import { redeleteAfterRestore } from "../lib/deletion/redelete.ts";
import { EXPORT_MAP } from "../lib/privacy/export.ts";
import { deleteSupportUserData } from "../lib/support/deletion.ts";
import { SUPPORT_COLLECTION_NAMES } from "../lib/support/model.ts";
import { importLearningHarness } from "./helpers/import-learning-harness.ts";
import { PrivacyFakeFirestore } from "./helpers/privacy-fake-firestore.ts";
import { memoryContext, memoryLog } from "./helpers/support-memory.ts";

const UID = "scan-owner", OTHER = "scan-owner-other";
const ORDER = ["stripe", "importLearning", "support", "topLevel", "storage", "firestore", "auth"];
// Every EXPORT_MAP user collection, with actual nesting, plus unknown/orphan descendants.
const USER_PATHS = [
  "preferences/current", "trades/trade", "trades/trade/screenshots/image", "trades/trade/journal/entry",
  "accounts/account", ...["days", "financeEntries", "financeEvaluations", "payoutAllocations", "financeSettings", "importIdentity", "executionClaims"].map((c) => `accounts/account/${c}/entry`),
  ...["dayNotes", "calendarNotes", "reviews", "coachMeta", "coachCommitments", "coachConversations", "coachUsage", "development", "developmentFocuses"].map((c) => `${c}/entry`),
  "setups/setup", "setups/setup/revisions/revision", "setups/setup/examples/image",
  ...["calendarEvents", "insights", "insightsUsage", "dayNoteUsage", "billing"].map((c) => `${c}/entry`),
  "imports/job", "imports/job/items/item", "imports/job/plan/current", "importSessions/session",
  ...["source", "state", "preview", "handoff", "learningOffers"].map((c) => `importSessions/session/${c}/entry`),
  ...["importSessionArchives", "importMappings", "importFinancialGroups", "importEnrichments", "importLearningPrivate", "importWorkerAccounts", "importWorkflowMeta"].map((c) => `${c}/entry`),
  "importEnrichments/entry/proof/current", "importLearningPrivate/votes/cohorts/cohort",
  "importLearningPrivate/exposures/cohorts/cohort-1", "futureUnknown/missing/children/orphan",
];
const ownedCollections = ["_importWorkerQueue", "_importSourceCleanup", "_importWorkerSlots"];

class MemoryStripe implements StripeDeletionClient {
  customerData = new Map<string, { id: string; metadata: { uid: string } }>();
  subscriptionData = new Map<string, { id: string; customer: string; status: string }>();
  methodData = new Map<string, { id: string; customer: string | null }>();
  invoices = [{ id: "invoice", paid: true }];
  charges = [{ id: "charge", refunded: false }];
  writes: { kind: string; id: string; params?: unknown; options?: unknown }[] = [];
  reads: { kind: string; params: unknown }[] = [];
  failCancel: string | null = null;
  failDetach: string | null = null;
  customers = {
    search: async (params: { query: string; limit: number; page?: string }) => {
      this.reads.push({ kind: "search", params });
      const uid = params.query.match(/^metadata\['uid'\]:'([^']+)'$/)?.[1];
      assert.ok(uid);
      const all = [...this.customerData.values()].filter((c) => c.metadata.uid === uid);
      const offset = Number(params.page ?? 0);
      return { data: all.slice(offset, offset + 1), has_more: offset + 1 < all.length, next_page: String(offset + 1) };
    },
    del: async () => { assert.fail("customers.del forbidden"); },
    update: async () => { assert.fail("customers.update forbidden"); },
  };
  private page<T extends { id: string }>(all: T[], after?: string) {
    const offset = after ? all.findIndex((item) => item.id === after) + 1 : 0;
    assert.ok(!after || offset > 0, "cursor still exists while paging");
    return { data: all.slice(offset, offset + 2), has_more: offset + 2 < all.length };
  }
  subscriptions = {
    list: async (params: { customer: string; status: "all"; limit: number; starting_after?: string }) => {
      assert.equal(params.status, "all");
      this.reads.push({ kind: "subscriptions", params });
      return this.page([...this.subscriptionData.values()].filter((s) => s.customer === params.customer), params.starting_after);
    },
    cancel: async (id: string, params: { prorate: false; invoice_now: false }, options: { idempotencyKey: string }) => {
      if (id === this.failCancel) throw new Error("Stripe unavailable");
      const subscription = this.subscriptionData.get(id)!;
      if (["canceled", "incomplete_expired"].includes(subscription.status)) throw new Error(`Stripe subscription cannot be canceled in status ${subscription.status}`);
      assert.deepEqual(params, { prorate: false, invoice_now: false });
      assert.equal(options.idempotencyKey, `vertsai-delete-cancel-${id}`);
      this.writes.push({ kind: "cancel", id, params, options });
      subscription.status = "canceled";
    },
  };
  paymentMethods = {
    list: async (params: { customer: string; limit: number; starting_after?: string }) => {
      this.reads.push({ kind: "methods", params });
      return this.page([...this.methodData.values()].filter((m) => m.customer === params.customer), params.starting_after);
    },
    detach: async (id: string) => {
      if (id === this.failDetach) throw new Error("Stripe detach unavailable");
      this.writes.push({ kind: "detach", id });
      this.methodData.get(id)!.customer = null;
    },
  };
  seed(uid: string, customer = `customer-${uid}`) {
    this.customerData.set(customer, { id: customer, metadata: { uid } });
    for (const status of ["active", "trialing", "past_due", "unpaid", "incomplete", "paused", "canceled", "incomplete_expired"]) {
      const id = `${customer}-${status}`;
      this.subscriptionData.set(id, { id, customer, status });
    }
    for (let n = 0; n < 3; n++) {
      const id = `${customer}-method-${n}`;
      this.methodData.set(id, { id, customer });
    }
  }
  snapshot() {
    return structuredClone({ customers: [...this.customerData], subscriptions: [...this.subscriptionData], methods: [...this.methodData], invoices: this.invoices, charges: this.charges });
  }
}

function harness() {
  const learning = importLearningHarness(), support = memoryContext(), tombstones = memoryLog();
  const reader = Object.assign(new PrivacyFakeFirestore(), { documents: learning.store });
  const stripe = new MemoryStripe();
  const files = new Set<string>(), authUsers = new Set<string>();
  const writes: string[] = [], calls: string[] = [];
  let failPath: string | null = null;
  let reassignSlot = false;
  let failTree = false, failAuth = false;
  const db = {
    doc: (path: string) => reader.doc(path),
    collection: (path: string) => reader.collection(path),
    recursiveDelete: async (ref: { path: string }) => {
      writes.push(`tree:${ref.path}`);
      if (failTree) {
        failTree = false;
        learning.store.delete(ref.path);
        learning.store.delete(`${ref.path}/billing/current`);
        throw new Error("Firestore recursive delete unavailable");
      }
      for (const path of learning.store.keys()) if (path === ref.path || path.startsWith(`${ref.path}/`)) learning.store.delete(path);
    },
    runTransaction: async <T>(work: (tx: { get: (ref: { path: string }) => ReturnType<ReturnType<typeof reader.doc>["get"]>; delete: (ref: { path: string }) => void }) => Promise<T>) => {
      const pending: string[] = [];
      const result = await work({
        get: async (ref) => {
          if (reassignSlot && ref.path === `_importWorkerSlots/${UID}`) {
            learning.store.set(ref.path, { ownerUid: OTHER });
            reassignSlot = false;
          }
          return reader.doc(ref.path).get();
        },
        delete: (ref) => { pending.push(ref.path); },
      });
      if (pending.includes(failPath!)) throw new Error("Firestore delete unavailable");
      for (const path of pending) { writes.push(`document:${path}`); learning.store.delete(path); }
      return result;
    },
  };
  const bucket = {
    getFiles: async ({ prefix }: { prefix: string }): Promise<[{ name: string; delete: (options: { ignoreNotFound: true }) => Promise<void> }[]]> => [
      [...files].filter((name) => name.startsWith(prefix)).map((name) => ({ name, delete: async (options) => {
        assert.deepEqual(options, { ignoreNotFound: true });
        writes.push(`file:${name}`); files.delete(name);
      } })),
    ],
  };
  const notFound = () => Object.assign(new Error("not found"), { code: "auth/user-not-found" });
  const auth = {
    getUser: async (uid: string) => { if (!authUsers.has(uid)) throw notFound(); return { uid }; },
    deleteUser: async (uid: string) => {
      if (!authUsers.has(uid)) throw notFound();
      if (failAuth) {
        failAuth = false;
        throw Object.assign(new Error("Auth unavailable"), { code: "auth/internal-error" });
      }
      writes.push(`auth:${uid}`); authUsers.delete(uid);
    },
  };
  // Load the actual server wiring with isolated SDK replacements. Its actual builder and
  // actual import-learning/support functions execute; no server SDK or credentials load.
  const dependencies: Record<string, unknown> = {
    "server-only": {},
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/firestore/storage": { getAdminBucket: () => bucket },
    "@/lib/auth/admin": { getAdminAuth: () => auth },
    "@/lib/billing/stripe": { getStripe: () => stripe },
    "@/lib/firestore/import-learning": learning.load("@/lib/firestore/import-learning"),
    "@/lib/support/deletion": { deleteSupportUserData },
    "@/lib/support/firestore-store": { supportContext: () => support.ctx },
    "@/lib/deletion/account": { deleteAccountData },
    "@/lib/deletion/steps": { buildAccountDeletionSteps },
    "@/lib/deletion/tombstone-log": { firestoreTombstoneLog: () => tombstones.log },
  };
  const code = ts.transpileModule(readFileSync("lib/deletion/server.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const server = {} as typeof import("../lib/deletion/server.ts");
  runInThisContext(`(function(exports,require){${code}\n})`)(server, (name: string) => {
    assert.ok(Object.hasOwn(dependencies, name), `Unexpected server dependency: ${name}`);
    return dependencies[name];
  });
  const steps = server.accountDeletionSteps(tombstones.log);
  function seed(uid: string, billingCustomer = true) {
    learning.put(`users/${uid}`, { uid, email: `${uid}@example.test` });
    for (const path of USER_PATHS) learning.put(`users/${uid}/${path}`, { content: "private" });
    learning.put(`users/${uid}/billing/current`, billingCustomer ? { customerId: `customer-${uid}` } : {});
    const seed = uid === UID ? "ab".repeat(32) : "cd".repeat(32);
    learning.put(`users/${uid}/importLearningPrivate/seed`, { version: 1, seed });
    const marker = createHmac("sha256", Buffer.from(seed, "hex")).update(JSON.stringify(["vertsai.import-learning.voter", 1, "cohort"])).digest("hex");
    learning.put("importLearningCohorts/cohort", { voters: 2, offered: 2 });
    learning.put("importLearningTransitions/transition", { aggregate: true });
    learning.put(`importLearningCohorts/cohort/voters/${marker}`, { version: 1 });
    learning.put(`importLearningCohorts/cohort/exposures/1-${marker}`, { version: 1 });
    for (const collection of ownedCollections) {
      learning.put(`${collection}/${collection === "_importSourceCleanup" ? `cleanup-${uid}` : uid}`, { ownerUid: uid });
    }
    // Queue and cleanup have distinct ids and quarantine records keyed by each id.
    learning.put(`_importWorkerQuarantine/${uid}`, { queueId: uid });
    learning.put(`_importWorkerQuarantine/cleanup-${uid}`, { queueId: `cleanup-${uid}` });
    learning.put(`coachTrialReplies/uid-${uid}`, { replies: 3 });
    learning.put(`trialLedger/email-key-${uid}`, { used: true });
    learning.put(`coachTrialReplies/email-key-${uid}`, { replies: 4 });
    for (const collection of SUPPORT_COLLECTION_NAMES) support.put(collection, { id: `${uid}-${collection}`, uid, issueId: `${uid}-supportIssues` });
    for (const path of ["trades/trade/screenshots/image/original.png", "trades/trade/screenshots/image/preview.webp", "setups/setup/examples/image/original.jpg", "setups/setup/examples/image/preview.webp", "orphan-upload"]) files.add(`users/${uid}/${path}`);
    authUsers.add(uid);
    stripe.seed(uid);
    return marker;
  }
  const run = (dryRun = false) => deleteAccountData({ log: tombstones.log, now: support.ctx.now, steps: steps.map((step) => ({ ...step, run: async (uid, options) => {
    assert.equal(await tombstones.log.hasAccount(uid), !options.dryRun || tombstones.entries.size > 0, "tombstone precedes every live step");
    calls.push(step.name); return step.run(uid, options);
  } })) }, UID, { dryRun });
  const snapshot = () => structuredClone({ docs: [...learning.store], support: support.snapshot(), files: [...files], users: [...authUsers], stripe: stripe.snapshot(), tombstones: [...tombstones.entries] });
  return { learning, support, tombstones, stripe, files, authUsers, writes, calls, steps, seed, run, snapshot, server,
    fail: (path: string | null) => { failPath = path; },
    reassign: () => { reassignSlot = true; },
    failTreeOnce: () => { failTree = true; },
    failAuthOnce: () => { failAuth = true; },
  };
}

function countsOnly(counts: Record<string, Record<string, number>>) {
  for (const values of Object.values(counts)) for (const count of Object.values(values)) assert.equal(typeof count, "number");
  assert.doesNotMatch(JSON.stringify(counts), /scan-owner|scan-other|@|customer-|method-|cohort|private/);
}

function assertDeleted(h: ReturnType<typeof harness>, marker: string) {
  assert.equal([...h.learning.store.keys()].filter((path) => path === `users/${UID}` || path.startsWith(`users/${UID}/`)).length, 0);
  for (const path of [`coachTrialReplies/uid-${UID}`, `_importWorkerQueue/${UID}`, `_importSourceCleanup/cleanup-${UID}`, `_importWorkerSlots/${UID}`, `_importWorkerQuarantine/${UID}`, `_importWorkerQuarantine/cleanup-${UID}`, `importLearningCohorts/cohort/voters/${marker}`, `importLearningCohorts/cohort/exposures/1-${marker}`]) assert.ok(!h.learning.store.has(path), path);
  for (const collection of SUPPORT_COLLECTION_NAMES) assert.equal(h.support.docs(collection).filter((doc) => doc.uid === UID).length, 0, collection);
  assert.equal([...h.files].filter((path) => path.startsWith(`users/${UID}/`)).length, 0);
  assert.ok(!h.authUsers.has(UID));
  assert.equal([...h.stripe.subscriptionData.values()].filter((s) => s.customer === `customer-${UID}` && ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"].includes(s.status)).length, 0);
  assert.equal([...h.stripe.methodData.values()].filter((m) => m.customer === `customer-${UID}`).length, 0);
}

test("production list deletes all account data in order; restore and retries reuse it; other user and retained records survive", async () => {
  const h = harness(), marker = h.seed(UID); h.seed(OTHER);
  // Guard the fixture's coverage against additions to the export inventory.
  const seededCollections = new Set(USER_PATHS.flatMap((path) => path.split("/").filter((_, i) => i % 2 === 0)));
  for (const collection of Object.keys(EXPORT_MAP)) {
    if (["users", "trialLedger", "coachTrialReplies", ...SUPPORT_COLLECTION_NAMES].includes(collection) || collection.includes("/")) continue;
    assert.ok(seededCollections.has(collection), `Seed missing: ${collection}`);
  }
  const protectedDocs = [...h.learning.store].filter(([path]) => path !== `users/${UID}` && !path.startsWith(`users/${UID}/`) && !path.endsWith(`/${UID}`) && !path.endsWith(`/cleanup-${UID}`) && path !== `coachTrialReplies/uid-${UID}` && !path.endsWith(marker));
  const protectedCopy = structuredClone(protectedDocs);
  const otherSupport = SUPPORT_COLLECTION_NAMES.map((c) => h.support.docs(c).filter((d) => d.uid === OTHER));
  const stripeBefore = h.stripe.snapshot();
  assert.deepEqual(h.steps.map((s) => s.name), ORDER);
  const counts = await h.run();
  assert.deepEqual(h.calls, ORDER);
  assert.deepEqual(counts.stripe, { customers: 1, subscriptionsCanceled: 6, paymentMethodsDetached: 3 });
  assert.deepEqual(counts.importLearning, { votes: 1, exposures: 1, seed: 1, legacyVoters: 1, legacyExposures: 1 });
  assert.equal(counts.support.deleted, SUPPORT_COLLECTION_NAMES.length);
  assert.deepEqual(counts.topLevel, { coachTrialReplies: 1, _importWorkerQueue: 1, _importSourceCleanup: 1, _importWorkerQuarantine: 2, _importWorkerSlots: 1 });
  assert.deepEqual(counts.storage, { files: 5 });
  assert.ok(counts.firestore.documents > 40);
  assert.deepEqual(counts.auth, { users: 1 });
  countsOnly(counts); assertDeleted(h, marker);
  assert.deepEqual(protectedDocs.map(([path]) => [path, h.learning.store.get(path)]), protectedCopy);
  assert.deepEqual(SUPPORT_COLLECTION_NAMES.map((c) => h.support.docs(c).filter((d) => d.uid === OTHER)), otherSupport);
  assert.ok(h.authUsers.has(OTHER));
  assert.equal([...h.files].filter((path) => path.startsWith(`users/${OTHER}/`)).length, 5);
  assert.deepEqual(h.stripe.snapshot().customers, stripeBefore.customers);
  assert.deepEqual(h.stripe.invoices, stripeBefore.invoices); assert.deepEqual(h.stripe.charges, stripeBefore.charges);
  assert.deepEqual([...h.stripe.subscriptionData].filter(([, s]) => s.customer === `customer-${OTHER}`), stripeBefore.subscriptions.filter(([, s]) => s.customer === `customer-${OTHER}`));
  assert.deepEqual([...h.stripe.methodData].filter(([, m]) => m.customer === `customer-${OTHER}`), stripeBefore.methods.filter(([, m]) => m.customer === `customer-${OTHER}`));
  const stripeWrites = h.stripe.writes.length, writes = h.writes.length;
  const again = await h.run(); countsOnly(again);
  assert.ok(Object.values(again).every((step) => Object.values(step).every((count) => count === 0)));
  assert.equal(h.stripe.writes.length, stripeWrites); assert.equal(h.writes.length, writes);
  h.seed(UID);
  const restored = await redeleteAfterRestore({ log: h.tombstones.log, support: h.support.ctx, steps: h.steps }, { dryRun: false });
  assertDeleted(h, marker); countsOnly(restored.accountSteps);
  assert.deepEqual(Object.keys(restored.accountSteps), ORDER);
  assert.equal(restored.accountSteps.stripe.subscriptionsCanceled, 6);
  assert.doesNotMatch(JSON.stringify(restored), /scan-owner|@|customer-/);
});

test("dry run and restore dry run write nothing in any service and return counts only", async () => {
  const h = harness(); h.seed(UID); h.seed(OTHER);
  const before = h.snapshot();
  const counts = await h.run(true); countsOnly(counts);
  assert.deepEqual(h.snapshot(), before);
  assert.equal(h.writes.length + h.learning.writes.length + h.stripe.writes.length + h.support.writes.length, 0);
  assert.deepEqual(counts.stripe, { customers: 1, subscriptionsCanceled: 6, paymentMethodsDetached: 3 });
  assert.equal(counts.storage.files, 5); assert.equal(counts.auth.users, 1);
  await h.tombstones.log.write({ kind: "account", uid: UID, deletedAt: h.support.now, expireAt: new Date(h.support.now.getTime() + 42 * 86400000) });
  const withTombstone = h.snapshot();
  countsOnly((await redeleteAfterRestore({ log: h.tombstones.log, support: h.support.ctx, steps: h.steps }, { dryRun: true })).accountSteps);
  assert.deepEqual(h.snapshot(), withTombstone);
});

test("Stripe fails part-way before other data steps; retry finishes with stable cancellation keys", async () => {
  const h = harness(), marker = h.seed(UID); h.seed(OTHER);
  const before = h.snapshot();
  h.stripe.failCancel = `customer-${UID}-trialing`;
  await assert.rejects(h.run(), /Stripe unavailable/);
  assert.deepEqual(h.calls, ["stripe"]);
  assert.deepEqual([...h.learning.store], before.docs);
  assert.equal(h.support.snapshot(), before.support);
  assert.deepEqual([...h.files], before.files); assert.deepEqual([...h.authUsers], before.users);
  assert.equal(h.writes.length + h.learning.writes.length, 0);
  h.stripe.failCancel = null;
  await h.run(); assertDeleted(h, marker);
  assert.equal(h.stripe.writes.filter((w) => w.id === `customer-${UID}-active`).length, 1);
});

test("stored billing customer id is unioned with every metadata.uid match without duplicates", async () => {
  const h = harness();
  h.learning.put(`users/${UID}/billing/current`, { customerId: "customer-A" });
  const customers = ["customer-A", "customer-B"];
  for (const customer of customers) {
    h.stripe.customerData.set(customer, { id: customer, metadata: { uid: UID } });
    h.stripe.subscriptionData.set(`${customer}-active`, { id: `${customer}-active`, customer, status: "active" });
    h.stripe.methodData.set(`${customer}-method`, { id: `${customer}-method`, customer });
  }
  const counts = await h.steps[0].run(UID, { dryRun: false });
  assert.deepEqual(counts, { customers: 2, subscriptionsCanceled: 2, paymentMethodsDetached: 2 });
  assert.equal(h.stripe.reads.filter((read) => read.kind === "search").length, 2);
  assert.equal(h.stripe.reads.filter((read) => read.kind === "subscriptions").length, 2);
  for (const customer of customers) {
    assert.equal(h.stripe.subscriptionData.get(`${customer}-active`)?.status, "canceled");
    assert.equal(h.stripe.methodData.get(`${customer}-method`)?.customer, null);
    assert.deepEqual(h.stripe.customerData.get(customer), { id: customer, metadata: { uid: UID } });
  }
});

test("missing billing customer id searches all metadata.uid customer pages, including after restore", async () => {
  const h = harness(), marker = h.seed(UID, false); h.seed(OTHER);
  h.stripe.seed(UID, "customer-extra");
  const counts = await h.run(); assertDeleted(h, marker);
  assert.deepEqual(counts.stripe, { customers: 2, subscriptionsCanceled: 12, paymentMethodsDetached: 6 });
  assert.equal([...h.stripe.methodData.values()].filter((m) => m.customer === "customer-extra").length, 0);
  assert.ok(h.stripe.reads.filter((r) => r.kind === "search").length >= 2);
  h.seed(UID, false);
  await redeleteAfterRestore({ log: h.tombstones.log, support: h.support.ctx, steps: h.steps }, { dryRun: false });
  assertDeleted(h, marker);
});

test("partial payment-method detachment stops before data steps and retries only remaining methods", async () => {
  const h = harness(), marker = h.seed(UID);
  const before = h.snapshot();
  h.stripe.failDetach = `customer-${UID}-method-1`;
  await assert.rejects(h.run(), /Stripe detach unavailable/);
  assert.deepEqual(h.calls, ["stripe"]);
  assert.deepEqual([...h.learning.store], before.docs);
  assert.equal(h.support.snapshot(), before.support);
  assert.deepEqual([...h.files], before.files); assert.deepEqual([...h.authUsers], before.users);
  h.stripe.failDetach = null;
  const counts = await h.run(); assertDeleted(h, marker);
  assert.deepEqual(counts.stripe, { customers: 1, subscriptionsCanceled: 0, paymentMethodsDetached: 2 });
  assert.equal(h.stripe.writes.filter((w) => w.id === `customer-${UID}-method-0`).length, 1);
});

test("partial recursive deletion and late Auth failure resume with missing profile and billing", async () => {
  for (const failure of ["firestore", "auth"]) {
    const h = harness(), marker = h.seed(UID); h.seed(OTHER);
    if (failure === "firestore") h.failTreeOnce();
    else h.failAuthOnce();
    await assert.rejects(h.run(), /unavailable/);
    assert.ok(!h.learning.store.has(`users/${UID}`));
    assert.ok(!h.learning.store.has(`users/${UID}/billing/current`));
    assert.ok(h.authUsers.has(UID));
    assert.ok(!h.calls.includes("auth") || failure === "auth");
    if (failure === "firestore") assert.ok(h.learning.store.has(`users/${UID}/futureUnknown/missing/children/orphan`));
    const counts = await h.run(); assertDeleted(h, marker);
    assert.deepEqual(counts.stripe, { customers: 0, subscriptionsCanceled: 0, paymentMethodsDetached: 0 });
    assert.ok(h.stripe.reads.some((read) => read.kind === "search"));
    assert.deepEqual(counts.auth, { users: 1 });
    assert.ok(h.learning.store.has(`users/${OTHER}`)); assert.ok(h.authUsers.has(OTHER));
  }
});

test("quarantine deletion failure retains queue/cleanup ownership for a successful retry", async () => {
  for (const id of [UID, `cleanup-${UID}`]) {
    const h = harness(), marker = h.seed(UID);
    h.fail(`_importWorkerQuarantine/${id}`);
    await assert.rejects(h.run(), /Firestore delete unavailable/);
    const source = id === UID ? `_importWorkerQueue/${id}` : `_importSourceCleanup/${id}`;
    assert.ok(h.learning.store.has(source));
    assert.ok(h.files.size > 0); assert.ok(h.authUsers.has(UID));
    h.fail(null); await h.run(); assertDeleted(h, marker);
  }
});

test("worker slot reassigned to another user is retained by the real transactional wiring", async () => {
  const h = harness(); h.seed(UID); h.reassign();
  const counts = await h.run();
  assert.deepEqual(h.learning.store.get(`_importWorkerSlots/${UID}`), { ownerUid: OTHER });
  assert.equal(counts.topLevel._importWorkerSlots, 0);
});

test("shared support step still retains held records cut down", async () => {
  const h = harness(); h.seed(UID);
  h.support.put("supportIssues", { id: "held", uid: UID, holdReason: "chargeback", holdStartedAt: h.support.now });
  h.support.put("supportMessages", { id: "held-message", uid: UID, issueId: "held", content: "evidence" });
  const counts = await h.run();
  assert.equal(counts.support.retainedHeldIssues, 1); assert.equal(counts.support.retainedRecords, 2);
  assert.equal(h.support.col("supportIssues").get("held")?.accountDeleted, true);
  assert.equal(h.support.col("supportMessages").get("held-message")?.accountDeleted, true);
});

test("invalid uid fails before tombstone or any service access; Storage never deletes a foreign result", async () => {
  const h = harness();
  for (const uid of ["", " ", ".", "..", "a/b", "a\\b", "a'b", 'a"b', "a\n", "a\x7f", "a\x85", "a".repeat(129)]) {
    await assert.rejects(deleteAccountData({ log: h.tombstones.log, steps: h.steps, now: h.support.ctx.now }, uid));
  }
  assert.equal(h.tombstones.entries.size + h.stripe.reads.length + h.learning.reads.length, 0);
  await assert.rejects(deleteUserStorage({ getFiles: async () => [[{ name: `users/${OTHER}/file`, delete: async () => assert.fail("foreign delete") }]] }, UID, { dryRun: false }), /prefix mismatch/);
});

test("Auth treats only user-not-found as complete, and propagates other errors in both modes", async () => {
  for (const dryRun of [true, false]) {
    const unavailable = async () => { throw Object.assign(new Error("Auth unavailable"), { code: "auth/internal-error" }); };
    await assert.rejects(deleteUserAuth({ getUser: unavailable, deleteUser: unavailable }, UID, { dryRun }), /Auth unavailable/);
  }
});

test("isolated Stripe function pages all lists and counts without mutating in dry run", async () => {
  const stripe = new MemoryStripe(); stripe.seed(UID);
  const before = stripe.snapshot();
  assert.deepEqual(await cancelSubscriptionsForDeletion(stripe, [`customer-${UID}`, `customer-${UID}`], { dryRun: true }), { customers: 1, subscriptionsCanceled: 6, paymentMethodsDetached: 3 });
  assert.deepEqual(stripe.snapshot(), before); assert.equal(stripe.writes.length, 0);
  await cancelSubscriptionsForDeletion(stripe, [`customer-${UID}`], { dryRun: false });
  assert.equal(stripe.writes.filter((w) => w.kind === "cancel").length, 6);
  assert.equal(stripe.writes.filter((w) => w.kind === "detach").length, 3);
});

test("deletion cancels all six billable or resumable subscription statuses and retains terminal subscriptions and billing records", async () => {
  const statuses = ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"];
  assert.deepEqual(DELETION_CANCEL_STATUSES, statuses);
  const h = harness(); h.seed(UID);
  const customer = `customer-${UID}`;
  assert.deepEqual([...h.stripe.subscriptionData.values()].map((s) => s.status), [...statuses, "canceled", "incomplete_expired"]);
  const before = h.stripe.snapshot();

  const counts = await h.run();

  assert.equal(counts.stripe.subscriptionsCanceled, 6);
  assert.equal([...h.stripe.subscriptionData.values()].filter((s) => statuses.includes(s.status)).length, 0);
  const cancellations = h.stripe.writes.filter((w) => w.kind === "cancel");
  assert.equal(cancellations.length, 6);
  for (const status of statuses) {
    const id = `${customer}-${status}`;
    assert.deepEqual(cancellations.filter((w) => w.id === id), [{
      kind: "cancel", id,
      params: { prorate: false, invoice_now: false },
      options: { idempotencyKey: `vertsai-delete-cancel-${id}` },
    }]);
    assert.equal(h.stripe.subscriptionData.get(id)?.status, "canceled");
  }
  for (const status of ["canceled", "incomplete_expired"]) {
    const id = `${customer}-${status}`;
    assert.equal(cancellations.filter((w) => w.id === id).length, 0);
    assert.deepEqual(h.stripe.subscriptionData.get(id), { id, customer, status });
  }
  assert.deepEqual(h.stripe.customerData.get(customer), { id: customer, metadata: { uid: UID } });
  assert.deepEqual(h.stripe.snapshot().customers, before.customers);
  assert.deepEqual(h.stripe.invoices, before.invoices);
  assert.deepEqual(h.stripe.charges, before.charges);
});

test("Stripe stub rejects cancellation of an already-canceled subscription", async () => {
  const stripe = new MemoryStripe(); stripe.seed(UID);
  const id = `customer-${UID}-canceled`;
  const before = stripe.snapshot();
  await assert.rejects(stripe.subscriptions.cancel(id, { prorate: false, invoice_now: false }, { idempotencyKey: `vertsai-delete-cancel-${id}` }), /cannot be canceled/);
  assert.deepEqual(stripe.snapshot(), before);
  assert.equal(stripe.writes.length, 0);
});
