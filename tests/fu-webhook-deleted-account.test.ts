import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import { NextRequest, NextResponse } from "next/server.js";
import ts from "typescript";

const UID = "deleted-account-owner-unique";
const EMAIL = "deleted-owner@example.test";
const CUSTOMER = "cus_private_customer";
const SUBSCRIPTION = "sub_private_subscription";
const UID_HASH = createHash("sha256").update(UID).digest("hex").slice(0, 12);
const BILLING_PATH = `users/${UID}/billing/current`;
const EVENT_TYPES = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
] as const;
type EventType = typeof EVENT_TYPES[number];

// Same transpile + explicit dependency loader as scan-04-checkout-once. Only these
// real modules load; unexpected imports fail before any SDK or credentials can load.
function loadModule(path: string, dependencies: Record<string, unknown>, logger: unknown) {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, {
    exports,
    require: (name: string) => {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    console: logger,
  }, { filename: path });
  return exports;
}

function eventObject(type: EventType) {
  if (type === "checkout.session.completed") return { subscription: { id: SUBSCRIPTION } };
  if (type.startsWith("invoice.")) {
    return { parent: { subscription_details: { subscription: SUBSCRIPTION } } };
  }
  return { id: SUBSCRIPTION };
}

function harness({
  tombstone = false,
  customerMetadata = false,
  race = null as "read" | "save" | null,
  lookupFailure = false,
} = {}) {
  const store = new Map<string, Record<string, unknown>>();
  const operations: string[] = [];
  const warnings: unknown[][] = [];
  const errors: unknown[][] = [];
  let hasTombstone = tombstone;
  let lookups = 0;
  let customerReads = 0;
  let verified = 0;
  const logger = {
    warn: (...args: unknown[]) => warnings.push(args),
    error: (...args: unknown[]) => errors.push(args),
  };
  // In-memory Firestore only. Load the actual billing adapter so its read, merge
  // write and cleanup delete all run, including the exact document path.
  const doc = (path: string) => ({
    collection: (name: string) => collection(`${path}/${name}`),
    async get() {
      assert.equal(path, BILLING_PATH);
      operations.push("read");
      if (race === "read") hasTombstone = true;
      return { exists: store.has(path), data: () => store.get(path) };
    },
    async set(fields: Record<string, unknown>, options: { merge: boolean }) {
      assert.equal(path, BILLING_PATH);
      assert.equal(options.merge, true);
      operations.push("save");
      if (race === "save") hasTombstone = true;
      store.set(path, { ...store.get(path), ...fields });
    },
    async delete() {
      assert.equal(path, BILLING_PATH);
      operations.push("delete");
      store.delete(path);
    },
  });
  const collection = (path: string) => ({ doc: (id: string) => doc(`${path}/${id}`) });
  const billing = loadModule("lib/firestore/billing.ts", {
    "server-only": {},
    "@/lib/firestore/admin": { getAdminDb: () => ({ collection }) },
  }, logger);
  const subscription = {
    id: SUBSCRIPTION,
    customer: CUSTOMER,
    metadata: customerMetadata ? {} : { uid: UID },
    status: "active",
    items: { data: [{ current_period_end: 1_800_000_000, price: { id: "price_monthly" } }] },
    cancel_at_period_end: false,
    cancel_at: 1_799_000_000,
  };
  const stripe = {
    subscriptions: {
      async retrieve(id: string) {
        assert.equal(id, SUBSCRIPTION);
        return subscription;
      },
    },
    customers: {
      async retrieve(id: string) {
        assert.equal(id, CUSTOMER);
        customerReads++;
        return { id, metadata: { uid: UID }, email: EMAIL };
      },
    },
    webhooks: {
      async constructEventAsync(payload: string, signature: string, secret: string) {
        assert.equal(signature, "stub-signature");
        assert.equal(secret, "stub-secret");
        verified++;
        return JSON.parse(payload);
      },
    },
  };
  const stripeDeps = { getStripe: () => stripe, webhookSecret: () => "stub-secret" };
  const sync = loadModule("lib/billing/sync.ts", {
    "server-only": {},
    "node:crypto": { createHash },
    "@/lib/billing/stripe": stripeDeps,
    "@/lib/firestore/billing": billing,
    "@/lib/deletion/tombstone-log": {
      firestoreTombstoneLog: () => ({
        async hasAccount(uid: string) {
          assert.equal(uid, UID);
          lookups++;
          if (lookupFailure) throw new Error("Deletion log unavailable");
          return hasTombstone;
        },
      }),
    },
  }, logger);
  const route = loadModule("app/api/stripe/webhook/route.ts", {
    "next/server": { NextResponse },
    "@/lib/billing/stripe": stripeDeps,
    "@/lib/billing/sync": sync,
    "@/lib/billing/enabled": { billingEnabled: () => true },
  }, logger) as typeof import("../app/api/stripe/webhook/route.ts");
  return {
    store, operations, warnings, errors, subscription,
    lookups: () => lookups,
    customerReads: () => customerReads,
    verified: () => verified,
    async post(type: EventType) {
      return route.POST(new NextRequest("https://app.example.test/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": "stub-signature" },
        body: JSON.stringify({ type, data: { object: eventObject(type) } }),
      }));
    },
  };
}

async function assertOutcome(response: Response, outcome: string) {
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, outcome });
}

function assertPrivateWarning(h: ReturnType<typeof harness>) {
  assert.equal(h.warnings.length, 1, "exactly one warning per refused webhook");
  assert.equal(h.warnings[0].length, 1, "only one log argument");
  const message = String(h.warnings[0][0]);
  assert.match(message, new RegExp(`\\buidHash=${UID_HASH}\\b`));
  for (const privateValue of [UID, EMAIL, CUSTOMER, SUBSCRIPTION]) {
    assert.ok(!JSON.stringify([...h.warnings, ...h.errors]).includes(privateValue), privateValue);
  }
  assert.equal(h.errors.length, 0);
}

for (const type of EVENT_TYPES) {
  for (const customerMetadata of [false, true]) {
    const source = customerMetadata ? "customer metadata" : "subscription metadata";
    it(`${type}: tombstone blocks all user access (${source})`, async () => {
      const h = harness({ tombstone: true, customerMetadata });
      // An existing record must also survive untouched: refusal performs no cleanup.
      h.store.set(BILLING_PATH, { sentinel: "unchanged" });
      const before = structuredClone([...h.store]);
      await assertOutcome(await h.post(type), "deleted-account");
      assert.deepEqual([...h.store], before);
      assert.deepEqual(h.operations, [], "no read, write or delete under users/{uid}");
      assert.equal(h.lookups(), 1);
      assert.equal(h.customerReads(), Number(customerMetadata));
      assert.equal(h.verified(), 1);
      assertPrivateWarning(h);
      // An absent billing document must remain absent too.
      h.store.clear();
      h.warnings.length = 0;
      await assertOutcome(await h.post(type), "deleted-account");
      assert.equal(h.store.size, 0);
      assert.deepEqual(h.operations, []);
      assertPrivateWarning(h);
    });

    it(`${type}: no tombstone preserves the saved record (${source})`, async () => {
      const h = harness({ customerMetadata });
      h.store.set(BILLING_PATH, { trialStartedAtMs: 123, dismissedNotices: { trial1: 456 } });
      await assertOutcome(await h.post(type), "saved");
      const record = h.store.get(BILLING_PATH)!;
      const { updatedAtMs, ...fields } = record;
      assert.equal(typeof updatedAtMs, "number");
      assert.deepEqual(fields, {
        trialStartedAtMs: 123,
        dismissedNotices: { trial1: 456 },
        customerId: CUSTOMER,
        subscriptionId: SUBSCRIPTION,
        status: "active",
        currentPeriodEndMs: 1_800_000_000_000,
        cancelAtPeriodEnd: true,
        cancelAtMs: 1_799_000_000_000,
        priceId: "price_monthly",
      });
      assert.deepEqual(h.operations, ["read", "save"]);
      assert.equal(h.lookups(), 2);
      assert.equal(h.customerReads(), Number(customerMetadata));
      assert.deepEqual(h.warnings, []);
    });
  }

  it(`${type}: a late closed subscription still skips a different open subscription`, async () => {
    const h = harness();
    h.subscription.status = "canceled";
    h.store.set(BILLING_PATH, { subscriptionId: "sub_new_open", status: "active" });
    const before = structuredClone([...h.store]);
    await assertOutcome(await h.post(type), "skipped");
    assert.deepEqual([...h.store], before);
    assert.deepEqual(h.operations, ["read"]);
    assert.equal(h.lookups(), 1);
    assert.deepEqual(h.warnings, []);
  });

  for (const race of ["read", "save"] as const) {
    it(`${type}: tombstone appearing during ${race} removes the raced billing save`, async () => {
      const h = harness({ race });
      await assertOutcome(await h.post(type), "deleted-account");
      assert.ok(!h.store.has(BILLING_PATH));
      assert.deepEqual(h.operations, ["read", "save", "delete"]);
      assert.equal(h.lookups(), 2);
      assertPrivateWarning(h);
    });
  }

  it(`${type}: unknown tombstone state returns 500 before any user access`, async () => {
    const h = harness({ lookupFailure: true });
    h.store.set(BILLING_PATH, { sentinel: "unchanged" });
    const before = structuredClone([...h.store]);
    const response = await h.post(type);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Could not process event." });
    assert.deepEqual([...h.store], before);
    assert.deepEqual(h.operations, []);
    assert.equal(h.lookups(), 1);
    assert.deepEqual(h.warnings, []);
    assert.equal(h.errors.length, 1);
  });
}
