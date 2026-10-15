import "server-only";

import type { SessionUser } from "@/lib/auth/session";
import { getStripe } from "@/lib/billing/stripe";
import { getBillingRecord, saveCustomerId } from "@/lib/firestore/billing";

/**
 * The trader's Stripe customer, made the first time they press Subscribe.
 *
 * The idempotency key is per trader, so a double click or two open tabs within Stripe's
 * 24-hour window get the same customer back instead of two. The uid travels in metadata,
 * which is how the webhook finds the trader again.
 */
export async function ensureCustomer(user: SessionUser): Promise<string> {
  const record = await getBillingRecord(user.uid);
  if (record.customerId) return record.customerId;

  const customer = await getStripe().customers.create(
    {
      email: user.email ?? undefined,
      name: user.name ?? undefined,
      metadata: { uid: user.uid },
    },
    { idempotencyKey: `vertsai-customer-${user.uid}` },
  );

  await saveCustomerId(user.uid, customer.id);
  return customer.id;
}
