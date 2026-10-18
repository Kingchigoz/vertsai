import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { getSessionUser } from "@/lib/auth/session";
import { getBillingAccess } from "@/lib/billing/access";
import { subscriptionBlocksCheckout } from "@/lib/billing/checkout-guard";
import { ensureCustomer } from "@/lib/billing/customer";
import { isSameOrigin } from "@/lib/billing/same-origin";
import { appUrl, getStripe, monthlyPriceId } from "@/lib/billing/stripe";
import { billingEnabled } from "@/lib/billing/enabled";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";
import { cancelSubscriptionsForDeletion } from "@/lib/deletion/stripe";
import { deleteBillingRecord } from "@/lib/firestore/billing";

/**
 * Subscribe: send the trader to Stripe-hosted Checkout.
 *
 * A plain form POST answered with a 303, so Subscribe works without any client script.
 * Managed Payments is on, which makes Stripe (through Link) the seller of record: it
 * works out and remits sales tax, VAT and GST, and handles fraud and disputes.
 *
 * Nothing is granted here. Access opens when the webhook hears from Stripe that the
 * subscription exists, never because a trader reached a success URL.
 */
export async function POST(request: NextRequest) {
  /* Billing is switched off (lib/billing/enabled): this route does not exist yet. */
  if (!billingEnabled()) return new NextResponse(null, { status: 404 });
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(appUrl("/login?next=/app/settings"), 303);
  }

  try {
    const tombstones = firestoreTombstoneLog();
    if (await tombstones.hasAccount(user.uid)) return NextResponse.redirect(appUrl("/app/settings?checkout=error#billing"), 303);
    // Three layers: disable pending submits in the UI, check the mirror plus Stripe here,
    // and deduplicate concurrent Checkouts within Stripe's 24-hour idempotency window.
    const access = await getBillingAccess(user.uid);
    if (access.kind === "subscribed" || access.kind === "payment_issue") {
      return NextResponse.redirect(appUrl("/app/settings#billing"), 303);
    }
    const stripe = getStripe();
    const [customer, price] = await Promise.all([ensureCustomer(user), monthlyPriceId()]);
    if (await tombstones.hasAccount(user.uid)) {
      await cancelSubscriptionsForDeletion(stripe, [customer], { dryRun: false });
      await deleteBillingRecord(user.uid);
      return NextResponse.redirect(appUrl("/app/settings?checkout=error#billing"), 303);
    }

    async function existingSubscriptionResponse() {
      // Stripe auto-paginates, so an older live subscription cannot hide behind canceled ones.
      for await (const subscription of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
        if (subscriptionBlocksCheckout(subscription.status)) {
          if (subscription.status === "unpaid" || subscription.status === "paused") {
            const portal = await stripe.billingPortal.sessions.create({
              customer,
              return_url: appUrl("/app/settings?portal=returned#billing"),
            });
            return NextResponse.redirect(portal.url, 303);
          }
          return NextResponse.redirect(appUrl("/app/settings#billing"), 303);
        }
      }
      return null;
    }

    // Keep every parameter stable for this user + price, including on the retry below.
    const params = {
      mode: "subscription" as const,
      customer,
      client_reference_id: user.uid,
      line_items: [{ price, quantity: 1 }],
      managed_payments: { enabled: true },
      metadata: { uid: user.uid },
      subscription_data: { metadata: { uid: user.uid } },
      success_url: appUrl("/app/settings?checkout=success&session_id={CHECKOUT_SESSION_ID}#billing"),
      cancel_url: appUrl("/app/settings?checkout=canceled#billing"),
    };
    let idempotencyKey = `vertsai-checkout-${user.uid}-${price}`;
    const seen = new Set<string>();
    while (true) {
      const existing = await existingSubscriptionResponse();
      if (existing) return existing;
      const options = { idempotencyKey };
      let session;
      try {
        session = await stripe.checkout.sessions.create(params, options);
      } catch (error) {
        if (!error || typeof error !== "object" || !("code" in error) || error.code !== "idempotency_key_in_use") {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        session = await stripe.checkout.sessions.create(params, options);
      }

      // Stripe replays the original response for a key, even after that Session has
      // completed or expired. Retrieve its current state before serving its URL.
      const current = await stripe.checkout.sessions.retrieve(session.id);
      if (await tombstones.hasAccount(user.uid)) {
        // The tombstone may have appeared while Stripe created Checkout. Retire every
        // open Session and sweep subscriptions before returning from this request.
        await cancelSubscriptionsForDeletion(stripe, [customer], { dryRun: false });
        await deleteBillingRecord(user.uid);
        return NextResponse.redirect(appUrl("/app/settings?checkout=error#billing"), 303);
      }
      if (current.status === "open") {
        if (!current.url) throw new Error("Checkout Session has no URL.");
        return NextResponse.redirect(current.url, 303);
      }
      if (current.status !== "complete" && current.status !== "expired") throw new Error("Checkout Session status is unavailable.");
      if (seen.has(current.id)) throw new Error("Checkout Session idempotency did not advance.");
      seen.add(current.id);
      idempotencyKey = `vertsai-checkout-after-${createHash("sha256").update(`${user.uid}:${price}:${current.id}`).digest("hex")}`;
    }
  } catch (error) {
    // Stripe's own error type and code only: never a key, a customer email or a uid.
    const code =
      error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
    console.warn(`[billing] checkout failed: ${code}`);
    return NextResponse.redirect(appUrl("/app/settings?checkout=error#billing"), 303);
  }
}
