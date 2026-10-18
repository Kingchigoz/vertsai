import { it } from "node:test";
import assert from "node:assert/strict";

import { cancelSubscriptionsForDeletion } from "../lib/deletion/stripe.ts";

type Session = { id: string; customer: string; mode: "subscription" | "payment"; status: "open" | "complete" | "expired" };

class StripeCheckoutFake {
  customers = { search: async () => assert.fail("isolated expiry test must not search for customers") };
  sessions = new Map<string, Session>();
  subscriptionsData = new Map<string, { id: string; customer: string; status: string }>();
  writes: string[] = [];
  completeOnExpire: string | null = null;
  private page<T extends { id: string }>(items: T[], after?: string) {
    const offset = after ? items.findIndex(item => item.id === after) + 1 : 0;
    assert.ok(!after || offset > 0, "pagination must use a known cursor");
    return { data: items.slice(offset, offset + 2), has_more: offset + 2 < items.length };
  }
  checkout = { sessions: {
    list: async (params: { customer: string; status: "open"; limit: number; starting_after?: string }) => {
      assert.equal(params.status, "open");
      assert.equal(params.limit, 100);
      return this.page([...this.sessions.values()].filter(session => session.customer === params.customer && session.status === "open"), params.starting_after);
    },
    expire: async (id: string) => {
      const session = this.sessions.get(id)!;
      if (id === this.completeOnExpire) {
        session.status = "complete";
        this.subscriptionsData.set(`sub-${id}`, { id: `sub-${id}`, customer: session.customer, status: "active" });
        throw Error("Checkout Session is not open");
      }
      if (session.status !== "open") throw Error("Checkout Session is not open");
      session.status = "expired";
      this.writes.push(`expire:${id}`);
    },
    retrieve: async (id: string) => this.sessions.get(id)!,
  } };
  subscriptions = {
    list: async (params: { customer: string; status: "all"; limit: number; starting_after?: string }) => {
      assert.equal(params.status, "all");
      return this.page([...this.subscriptionsData.values()].filter(subscription => subscription.customer === params.customer), params.starting_after);
    },
    cancel: async (id: string, params: { prorate: false; invoice_now: false }, options: { idempotencyKey: string }) => {
      assert.deepEqual(params, { prorate: false, invoice_now: false });
      assert.equal(options.idempotencyKey, `vertsai-delete-cancel-${id}`);
      this.subscriptionsData.get(id)!.status = "canceled";
      this.writes.push(`cancel:${id}`);
    },
  };
  paymentMethods = {
    list: async () => ({ data: [], has_more: false }),
    detach: async () => assert.fail("no payment methods in this test"),
  };
  complete(id: string) {
    const session = this.sessions.get(id)!;
    if (session.status !== "open") throw Error("Expired Checkout cannot be completed");
    session.status = "complete";
    this.subscriptionsData.set(`sub-${id}`, { id: `sub-${id}`, customer: session.customer, status: "active" });
  }
}

it("deletion dry-runs and expires every paginated open subscription Checkout before an old link can complete", async () => {
  const stripe = new StripeCheckoutFake();
  for (const id of ["cs-1", "cs-2", "cs-3"]) stripe.sessions.set(id, { id, customer: "cus-owner", mode: "subscription", status: "open" });
  stripe.sessions.set("cs-payment", { id: "cs-payment", customer: "cus-owner", mode: "payment", status: "open" });
  stripe.sessions.set("cs-other", { id: "cs-other", customer: "cus-other", mode: "subscription", status: "open" });

  const preview = await cancelSubscriptionsForDeletion(stripe, ["cus-owner"], { dryRun: true });
  assert.deepEqual(stripe.writes, []);
  const counts = await cancelSubscriptionsForDeletion(stripe, ["cus-owner"], { dryRun: false });
  assert.throws(() => stripe.complete("cs-1"), /Expired Checkout/);
  assert.deepEqual(preview, { customers: 1, checkoutSessionsExpired: 3, subscriptionsCanceled: 0, paymentMethodsDetached: 0 });
  assert.deepEqual(counts, { customers: 1, checkoutSessionsExpired: 3, subscriptionsCanceled: 0, paymentMethodsDetached: 0 });
  assert.deepEqual(stripe.writes, ["expire:cs-1", "expire:cs-2", "expire:cs-3"]);
  assert.equal(stripe.sessions.get("cs-payment")?.status, "open");
  assert.equal(stripe.sessions.get("cs-other")?.status, "open");
  assert.deepEqual(await cancelSubscriptionsForDeletion(stripe, ["cus-owner"], { dryRun: false }), {
    customers: 0, checkoutSessionsExpired: 0, subscriptionsCanceled: 0, paymentMethodsDetached: 0,
  });
});

it("a Checkout completion race is re-read and its new subscription canceled", async () => {
  const stripe = new StripeCheckoutFake();
  stripe.sessions.set("cs-race", { id: "cs-race", customer: "cus-owner", mode: "subscription", status: "open" });
  stripe.completeOnExpire = "cs-race";
  assert.deepEqual(await cancelSubscriptionsForDeletion(stripe, ["cus-owner"], { dryRun: false }), {
    customers: 1, checkoutSessionsExpired: 0, subscriptionsCanceled: 1, paymentMethodsDetached: 0,
  });
  assert.equal(stripe.sessions.get("cs-race")?.status, "complete");
  assert.equal(stripe.subscriptionsData.get("sub-cs-race")?.status, "canceled");
  assert.deepEqual(stripe.writes, ["cancel:sub-cs-race"]);
});
