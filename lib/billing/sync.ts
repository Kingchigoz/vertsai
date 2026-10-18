import "server-only";

import { createHash } from "node:crypto";
import type Stripe from "stripe";

import type { SubscriptionStatus } from "@/lib/billing/entitlement";
import { getStripe } from "@/lib/billing/stripe";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";
import { deleteBillingRecord, getBillingRecord, saveSubscription } from "@/lib/firestore/billing";
import type { TombstoneLog } from "@/lib/support/deletion-log";

interface SyncSubscriptionDeps {
  stripe: Pick<Stripe, "subscriptions" | "customers">;
  tombstoneLog: Pick<TombstoneLog, "hasAccount">;
  billingStore: {
    read: typeof getBillingRecord;
    save: typeof saveSubscription;
    delete: typeof deleteBillingRecord;
  };
  logger: Pick<Console, "warn">;
}

const OPEN: ReadonlySet<string> = new Set(["active", "trialing", "past_due"]);

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/** The trader a subscription belongs to: its own metadata first, then its customer's. */
async function uidFor(subscription: Stripe.Subscription, stripe: SyncSubscriptionDeps["stripe"]): Promise<string | null> {
  if (subscription.metadata?.uid) return subscription.metadata.uid;

  const customerId = idOf(subscription.customer);
  if (!customerId) return null;
  const customer = await stripe.customers.retrieve(customerId);
  if ("deleted" in customer && customer.deleted) return null;
  return (customer as Stripe.Customer).metadata?.uid ?? null;
}

/**
 * Copy one subscription from Stripe into the trader's billing record.
 *
 * Always re-reads the subscription from Stripe, so the record reflects Stripe now rather
 * than whatever an event carried when it was sent. That makes retries, duplicates and
 * out-of-order delivery harmless for a single subscription.
 *
 * Across two subscriptions (a trader who cancelled and later subscribed again), a late
 * event about the old, closed one must not overwrite the new, open one; that is the one
 * subscription-order guard below. Account tombstones also prevent deleted data returning.
 */
export async function syncSubscription(
  subscriptionId: string,
  {
    stripe = getStripe(),
    tombstoneLog,
    billingStore = { read: getBillingRecord, save: saveSubscription, delete: deleteBillingRecord },
    logger = console,
  }: Partial<SyncSubscriptionDeps> = {},
): Promise<"saved" | "skipped" | "deleted-account"> {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const uid = await uidFor(subscription, stripe);
  if (!uid) {
    logger.warn("[billing] subscription without a Vertsai uid; skipped");
    return "skipped";
  }

  const log = tombstoneLog ?? firestoreTombstoneLog();
  const deletedAccount = () => {
    logger.warn(`[billing] deleted account; uidHash=${createHash("sha256").update(uid).digest("hex").slice(0, 12)}`);
    return "deleted-account" as const;
  };
  // Lookup failures propagate: never access the user tree with an unknown deletion state.
  if (await log.hasAccount(uid)) return deletedAccount();

  const stored = await billingStore.read(uid);
  const storedIsOtherAndOpen =
    stored.subscriptionId !== null &&
    stored.subscriptionId !== subscription.id &&
    stored.status !== null &&
    OPEN.has(stored.status);
  if (storedIsOtherAndOpen && !OPEN.has(subscription.status)) {
    return "skipped";
  }

  const item = subscription.items.data[0];
  await billingStore.save(uid, {
    customerId: idOf(subscription.customer),
    subscriptionId: subscription.id,
    status: subscription.status as SubscriptionStatus,
    currentPeriodEndMs: item?.current_period_end ? item.current_period_end * 1000 : null,
    /* The portal on newer API versions cancels with cancel_at and leaves cancel_at_period_end false. */
    cancelAtPeriodEnd: subscription.cancel_at_period_end || subscription.cancel_at !== null,
    cancelAtMs: subscription.cancel_at ? subscription.cancel_at * 1000 : null,
    priceId: item?.price?.id ?? null,
  });
  // The tombstone lives in a separate database, so one transaction cannot cover both.
  // Deletion can start after our first check and sweep the user tree before this save.
  // Re-check after saving and remove any billing document we recreated in that race.
  if (await log.hasAccount(uid)) {
    await billingStore.delete(uid);
    return deletedAccount();
  }
  return "saved";
}

/** The subscription an event is about, whatever kind of object the event carries. */
export function subscriptionIdFromEvent(event: Stripe.Event): string | null {
  const object = event.data.object as unknown as Record<string, unknown>;

  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      return (object as { id: string }).id;
    case "checkout.session.completed":
      return idOf(object.subscription as string | { id: string } | null);
    case "invoice.paid":
    case "invoice.payment_failed": {
      // Since API 2025-03-31 the subscription sits under parent.subscription_details.
      const parent = object.parent as
        | { subscription_details?: { subscription?: string | { id: string } | null } | null }
        | null
        | undefined;
      return idOf(parent?.subscription_details?.subscription ?? null);
    }
    default:
      return null;
  }
}
