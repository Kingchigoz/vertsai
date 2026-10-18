import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import { NextRequest, NextResponse } from "next/server.js";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import { subscriptionBlocksCheckout } from "../lib/billing/checkout-guard.ts";

const native = createRequire(import.meta.url);

// Same transpile + explicit dependency injection pattern as import-learning-harness.
// Only the named real module is read; unexpected imports fail before any SDK can load.
function loadModule(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(code, {
    exports,
    require: (name: string) => {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    setTimeout,
    ...globals,
  }, { filename: path });
  return exports;
}

type CreateCall = { params: Record<string, unknown>; options?: { idempotencyKey?: string } };
type Session = { id: string; url: string | null; status: "open" | "complete" | "expired" };

function checkoutHarness({ concurrentConflict = false, failures = [] as string[] } = {}) {
  const users = new AsyncLocalStorage<string>();
  const subscriptions = new Map<string, string[]>();
  const mirrors = new Map<string, string>();
  const createCalls: CreateCall[] = [];
  const portalCalls: { customer: string; return_url: string }[] = [];
  const listCalls: { customer: string; status: string; limit: number }[] = [];
  const pages: string[][] = [];
  const sessions: Session[] = [];
  const ledger = new Map<string, { params: string; session: Session; pending: boolean }>();
  const warnings: string[] = [];
  const customerCalls: string[] = [];
  const deletedBillingRecords: string[] = [];
  const tombstoned = new Set<string>();
  const cleanupCalls: string[] = [];
  let tombstoneOnCreate = false;
  let tombstoneOnCustomer = false;
  let tombstoneReadFails = false;
  let completeOnRetrieve = false;
  const stripe = {
    subscriptions: {
      list(params: { customer: string; status: string; limit: number }) {
        listCalls.push(params);
        return {
          async *[Symbol.asyncIterator]() {
            const statuses = subscriptions.get(params.customer) ?? [];
            for (let offset = 0; offset < statuses.length; offset += params.limit) {
              const page = statuses.slice(offset, offset + params.limit);
              pages.push(page);
              for (const status of page) yield { status };
            }
          },
        };
      },
    },
    checkout: {
      sessions: {
        async create(params: CreateCall["params"], options?: CreateCall["options"]) {
          createCalls.push({ params, options });
          const failure = failures.shift();
          if (failure) throw { code: failure, message: "private uid/email/key must never be logged" };
          const key = options?.idempotencyKey;
          const serialized = JSON.stringify(params);
          const previous = key ? ledger.get(key) : undefined;
          if (previous) {
            assert.equal(serialized, previous.params, "Stripe requires identical params for key replay");
            if (previous.pending && concurrentConflict) throw { code: "idempotency_key_in_use" };
            return previous.session;
          }
          const session: Session = { id: `cs_${sessions.length + 1}`, url: `https://checkout.example.test/cs_${sessions.length + 1}`, status: "open" };
          sessions.push(session);
          if (tombstoneOnCreate) tombstoned.add(users.getStore()!);
          const entry = { params: serialized, session, pending: true };
          if (key) ledger.set(key, entry);
          await new Promise<void>((resolve) => setImmediate(resolve));
          entry.pending = false;
          return session;
        },
        async retrieve(id: string) {
          const session = sessions.find((candidate) => candidate.id === id);
          assert.ok(session);
          if (completeOnRetrieve && session.status === "open") {
            session.status = "complete";
            session.url = null;
            subscriptions.set(`cus_${users.getStore()!}`, ["active"]);
          }
          return session;
        },
      },
    },
    billingPortal: {
      sessions: {
        async create(params: { customer: string; return_url: string }) {
          portalCalls.push(params);
          return { url: `https://billing.example.test/portal_${portalCalls.length}` };
        },
      },
    },
  };
  const loaded = loadModule("app/api/billing/checkout/route.ts", {
    "node:crypto": native("node:crypto"),
    "next/server": { NextResponse },
    "@/lib/auth/session": { getSessionUser: async () => ({ uid: users.getStore()! }) },
    "@/lib/billing/access": { getBillingAccess: async (uid: string) => ({ kind: mirrors.get(uid) ?? "trial" }) },
    "@/lib/billing/checkout-guard": { subscriptionBlocksCheckout },
    "@/lib/billing/customer": { ensureCustomer: async ({ uid }: { uid: string }) => { customerCalls.push(uid); if (tombstoneOnCustomer) tombstoned.add(uid); return `cus_${uid}`; } },
    "@/lib/billing/same-origin": { isSameOrigin: () => true },
    "@/lib/billing/stripe": {
      getStripe: () => stripe,
      monthlyPriceId: async () => "price_monthly",
      appUrl: (path: string) => new URL(path, "https://app.example.test").toString(),
    },
    "@/lib/billing/enabled": { billingEnabled: () => true },
    "@/lib/deletion/tombstone-log": { firestoreTombstoneLog: () => ({ hasAccount: async (uid: string) => {
      if (tombstoneReadFails) throw Error("deletion log unavailable");
      return tombstoned.has(uid);
    } }) },
    "@/lib/deletion/stripe": { cancelSubscriptionsForDeletion: async (_stripe: unknown, customers: string[]) => {
      cleanupCalls.push(...customers);
      for (const session of sessions) {
        if (session.status === "open" && customers.includes(`cus_${users.getStore()!}`)) {
          session.status = "expired";
          session.url = null;
        }
      }
    } },
    "@/lib/firestore/billing": { deleteBillingRecord: async (uid: string) => { deletedBillingRecords.push(uid); } },
  }, { console: { warn: (message: string) => warnings.push(message) } }) as typeof import("../app/api/billing/checkout/route.ts");
  return {
    subscriptions, mirrors, createCalls, portalCalls, listCalls, pages, sessions, warnings, customerCalls, tombstoned, cleanupCalls, deletedBillingRecords,
    tombstoneOnCreate: () => { tombstoneOnCreate = true; },
    tombstoneOnCustomer: () => { tombstoneOnCustomer = true; },
    failTombstoneRead: () => { tombstoneReadFails = true; },
    completeOnRetrieve: () => { completeOnRetrieve = true; },
    post: (uid = "trader") => users.run(uid, () => loaded.POST(new NextRequest("https://app.example.test/api/billing/checkout", { method: "POST" }))),
  };
}

function assertRedirect(response: Response, path: string | null) {
  assert.ok(path);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), new URL(path, "https://app.example.test").toString());
}

for (const status of ["active", "trialing", "incomplete", "past_due", "canceled", "incomplete_expired", "unpaid", "paused"]) {
  const blocking = ["active", "trialing", "incomplete", "past_due", "unpaid", "paused"].includes(status);
  it(`pure guard: ${status} ${blocking ? "blocks" : "allows"} checkout`, () => {
    assert.equal(subscriptionBlocksCheckout(status), blocking);
  });
  it(`real route: Stripe ${status} ${blocking ? "refuses" : "allows"} checkout despite a stale mirror`, async () => {
    const h = checkoutHarness();
    h.subscriptions.set("cus_trader", [status]);
    const response = await h.post();
    assert.equal(h.listCalls.length, 1);
    assert.equal(h.listCalls[0].customer, "cus_trader");
    assert.equal(h.listCalls[0].status, "all");
    assert.equal(h.listCalls[0].limit, 100);
    assert.equal(h.sessions.length, blocking ? 0 : 1);
    assert.equal(h.createCalls.length, blocking ? 0 : 1);
    const recovery = status === "unpaid" || status === "paused";
    assert.equal(h.portalCalls.length, recovery ? 1 : 0);
    assertRedirect(response, recovery ? "https://billing.example.test/portal_1" : blocking ? "/app/settings#billing" : h.sessions[0].url);
    assert.deepEqual(h.warnings, []);
  });
}

it("unpaid and paused recover through only the signed-in trader's portal, without another Checkout", async () => {
  for (const status of ["unpaid", "paused"]) {
    const h = checkoutHarness();
    h.subscriptions.set("cus_trader", [status]);
    h.subscriptions.set("cus_other", ["active"]);
    assertRedirect(await h.post("trader"), "https://billing.example.test/portal_1");
    assert.equal(h.portalCalls.length, 1);
    assert.equal(h.portalCalls[0].customer, "cus_trader");
    assert.equal(h.portalCalls[0].return_url, "https://app.example.test/app/settings?portal=returned#billing");
    assert.equal(h.createCalls.length, 0);
    assert.deepEqual(h.listCalls.map(({ customer }) => customer), ["cus_trader"]);
  }
});

it("parallel POSTs create one session and redirect to the same URL with the per-user-and-price key", async () => {
  const h = checkoutHarness();
  const responses = await Promise.all([h.post(), h.post()]);
  assert.equal(h.sessions.length, 1);
  assert.equal(h.createCalls.length, 2);
  for (const call of h.createCalls) {
    assert.equal(call.options?.idempotencyKey, "vertsai-checkout-trader-price_monthly");
  }
  assert.deepEqual(h.createCalls[0].params, h.createCalls[1].params);
  for (const response of responses) assertRedirect(response, h.sessions[0].url);
  // A later replay still receives that same session object from the in-memory Stripe ledger.
  assertRedirect(await h.post(), h.sessions[0].url);
  assert.equal(h.sessions.length, 1);
  assert.deepEqual(h.warnings, []);
});

it("a terminal cached Checkout Session gets a fresh deterministic session for a later subscription", async () => {
  const h = checkoutHarness();
  assertRedirect(await h.post(), "https://checkout.example.test/cs_1");
  h.sessions[0].status = "expired";
  h.sessions[0].url = null;
  assertRedirect(await h.post(), "https://checkout.example.test/cs_2");
  assert.equal(h.sessions.length, 2);
  assert.equal(h.createCalls[1].options?.idempotencyKey, "vertsai-checkout-trader-price_monthly");
  assert.notEqual(h.createCalls[2].options?.idempotencyKey, h.createCalls[1].options?.idempotencyKey);
  assertRedirect(await h.post(), "https://checkout.example.test/cs_2");
  assert.equal(h.sessions.length, 2, "concurrent and repeated requests share the second open session");
});

it("two tabs after expiry share one replacement Session, including an in-use key retry", async () => {
  const h = checkoutHarness({ concurrentConflict: true });
  await h.post();
  h.sessions[0].status = "expired";
  h.sessions[0].url = null;
  const responses = await Promise.all([h.post(), h.post()]);
  assert.equal(h.sessions.length, 2);
  for (const response of responses) assertRedirect(response, "https://checkout.example.test/cs_2");
  const replacementKeys = h.createCalls.map(call => call.options?.idempotencyKey).filter(key => key !== "vertsai-checkout-trader-price_monthly");
  assert.equal(new Set(replacementKeys).size, 1);
  assert.ok(replacementKeys.length >= 2);
});

it("each later terminal Session advances to one new key", async () => {
  const h = checkoutHarness();
  await h.post();
  h.sessions[0].status = "complete";
  h.sessions[0].url = null;
  assertRedirect(await h.post(), "https://checkout.example.test/cs_2");
  h.sessions[1].status = "expired";
  h.sessions[1].url = null;
  assertRedirect(await h.post(), "https://checkout.example.test/cs_3");
  assert.equal(h.sessions.length, 3);
  const keys = h.createCalls.map(call => call.options?.idempotencyKey);
  assert.equal(new Set(keys).size, 3);
});

it("a completed Session that just created an active subscription does not rotate into a second Checkout", async () => {
  const h = checkoutHarness();
  h.completeOnRetrieve();
  assertRedirect(await h.post(), "/app/settings#billing");
  assert.equal(h.sessions.length, 1);
  assert.equal(h.createCalls.length, 1);
  assert.deepEqual(h.listCalls.map((call) => call.customer), ["cus_trader", "cus_trader"]);
});

it("a deleted account cannot start Checkout or create another customer", async () => {
  const h = checkoutHarness();
  h.tombstoned.add("trader");
  assertRedirect(await h.post(), "/app/settings?checkout=error#billing");
  assert.deepEqual(h.customerCalls, []);
  assert.deepEqual(h.createCalls, []);
});

it("an unavailable deletion log fails closed before Checkout", async () => {
  const h = checkoutHarness();
  h.failTombstoneRead();
  assertRedirect(await h.post(), "/app/settings?checkout=error#billing");
  assert.deepEqual(h.customerCalls, []);
  assert.deepEqual(h.createCalls, []);
  assert.deepEqual(h.warnings, ["[billing] checkout failed: unknown"]);
});

it("a tombstone during customer setup prevents Checkout creation", async () => {
  const h = checkoutHarness();
  h.tombstoneOnCustomer();
  assertRedirect(await h.post(), "/app/settings?checkout=error#billing");
  assert.deepEqual(h.customerCalls, ["trader"]);
  assert.deepEqual(h.createCalls, []);
  assert.deepEqual(h.cleanupCalls, ["cus_trader"]);
  assert.deepEqual(h.deletedBillingRecords, ["trader"]);
});

it("a tombstone during Stripe creation retires the Session before returning", async () => {
  const h = checkoutHarness();
  h.tombstoneOnCreate();
  assertRedirect(await h.post(), "/app/settings?checkout=error#billing");
  assert.equal(h.sessions.length, 1);
  assert.equal(h.sessions[0].status, "expired");
  assert.deepEqual(h.cleanupCalls, ["cus_trader"]);
  assert.deepEqual(h.deletedBillingRecords, ["trader"]);
});

it("a concurrent idempotency_key_in_use retries the identical create once", async () => {
  const h = checkoutHarness({ concurrentConflict: true });
  const responses = await Promise.all([h.post(), h.post()]);
  assert.equal(h.sessions.length, 1);
  assert.equal(h.createCalls.length, 3);
  for (const call of h.createCalls) {
    assert.equal(call.options?.idempotencyKey, "vertsai-checkout-trader-price_monthly");
    assert.deepEqual(call.params, h.createCalls[0].params);
  }
  for (const response of responses) assertRedirect(response, h.sessions[0].url);
  assert.deepEqual(h.warnings, []);
});

it("different users get independent keys and sessions", async () => {
  const h = checkoutHarness();
  const responses = await Promise.all([h.post("one"), h.post("two")]);
  assert.equal(h.sessions.length, 2);
  assert.deepEqual(h.createCalls.map((call) => call.options?.idempotencyKey).sort(), [
    "vertsai-checkout-one-price_monthly", "vertsai-checkout-two-price_monthly",
  ]);
  assert.notEqual(responses[0].headers.get("location"), responses[1].headers.get("location"));
  for (const response of responses) assert.equal(response.status, 303);
});

it("paginates past canceled subscriptions to find an older live subscription", async () => {
  const h = checkoutHarness();
  h.subscriptions.set("cus_trader", [...Array<string>(100).fill("canceled"), "past_due"]);
  assertRedirect(await h.post(), "/app/settings#billing");
  assert.equal(h.pages.length, 2);
  assert.equal(h.createCalls.length, 0);
});

it("retains the local mirror refusal before asking Stripe", async () => {
  for (const kind of ["subscribed", "payment_issue"]) {
    const h = checkoutHarness();
    h.mirrors.set("trader", kind);
    assertRedirect(await h.post(), "/app/settings#billing");
    assert.deepEqual(h.customerCalls, []);
    assert.deepEqual(h.listCalls, []);
    assert.deepEqual(h.createCalls, []);
  }
});

it("retries only once and keeps the existing code-only error redirect", async () => {
  for (const failures of [["idempotency_key_in_use", "idempotency_key_in_use"], ["card_error"]]) {
    const expectedCalls = failures.length;
    const finalCode = failures.at(-1);
    const h = checkoutHarness({ failures: [...failures] });
    assertRedirect(await h.post(), "/app/settings?checkout=error#billing");
    assert.equal(h.createCalls.length, expectedCalls);
    assert.equal(h.sessions.length, 0);
    assert.deepEqual(h.warnings, [`[billing] checkout failed: ${finalCode}`]);
  }
});

type FormProps = { method: string; action: string; className?: string; onSubmit: (event: { preventDefault: () => void }) => void; children: React.ReactElement<{ disabled: boolean; "aria-busy": boolean }> };

it("real SubscribeButton renders disabled and busy after native submit, resets on pageshow, and preserves preview", () => {
  let pending = false;
  const effects: (() => (() => void))[] = [];
  const listeners = new Map<string, () => void>();
  const loaded = loadModule("components/app/trial/TrialNotices.tsx", {
    "react/jsx-runtime": native("react/jsx-runtime"),
    react: {
      ...React,
      useState: (initial: boolean) => [pending || initial, (value: boolean) => { pending = value; }],
      useEffect: (effect: () => (() => void)) => effects.push(effect),
    },
    "next/link": {},
    "lucide-react": {},
    "@/components/app/coach/CoachPortrait": {},
    "@/components/app/trades/glass": {},
    "@/components/ui/Button": { buttonClassName: ({ variant, size, className }: { variant: string; size: string; className: string }) => `${variant} ${size} ${className}` },
    "@/app/app/trial-note-actions": {},
    "@/lib/cn": {},
    "@/lib/coach": {},
    "@/lib/insights/app-check-client": {},
    "@/lib/pricing": { PRICE: { symbol: "$", amount: 1, period: "month" }, TRIAL: { days: 7 } },
  }, {
    window: {
      addEventListener: (name: string, handler: () => void) => listeners.set(name, handler),
      removeEventListener: (name: string, handler: () => void) => { assert.equal(listeners.get(name), handler); listeners.delete(name); },
    },
  }) as typeof import("../components/app/trial/TrialNotices.tsx");
  const render = (preview = false) => loaded.SubscribeButton({ preview, variant: "secondary", size: "lg", className: "keep-layout", children: "Keep going" }) as React.ReactElement<FormProps>;
  const form = render();
  const cleanup = effects[0]();
  assert.equal(form.props.method, "post");
  assert.equal(form.props.action, "/api/billing/checkout");
  assert.equal(form.props.className, "keep-layout");
  assert.equal(form.props.children.props.disabled, false);
  assert.match(renderToStaticMarkup(form), /secondary lg w-full justify-center/);
  let prevented = false;
  const event = { preventDefault: () => { prevented = true; } };
  form.props.onSubmit(event);
  assert.equal(prevented, false, "native POST/303 must proceed");
  const busy = render();
  assert.equal(busy.props.children.props.disabled, true);
  assert.equal(busy.props.children.props["aria-busy"], true);
  assert.match(renderToStaticMarkup(busy), /disabled="" aria-busy="true"/);
  assert.match(renderToStaticMarkup(busy), />Keep going<\/button>/);
  assert.ok(listeners.has("pageshow"));
  listeners.get("pageshow")!();
  const restored = render();
  assert.equal(restored.props.children.props.disabled, false);
  assert.equal(restored.props.children.props["aria-busy"], false);
  render(true).props.onSubmit(event);
  assert.equal(prevented, true);
  assert.equal(pending, false, "preview does not enter pending state");
  cleanup();
  assert.equal(listeners.has("pageshow"), false);
});
