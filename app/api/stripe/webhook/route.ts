import { NextResponse, type NextRequest } from "next/server";

import { getStripe, webhookSecret } from "@/lib/billing/stripe";
import { subscriptionIdFromEvent, syncSubscription } from "@/lib/billing/sync";
import { billingEnabled } from "@/lib/billing/enabled";

/**
 * Stripe → Vertsai. The only place access to the paid product is switched on or off.
 *
 * Every request must carry a valid Stripe signature over the exact raw body, so the body
 * is read as text and never parsed before it is verified. No session cookie applies here;
 * Stripe is the caller.
 *
 * Events to send (Dashboard → Webhooks, or `stripe listen` locally):
 *   checkout.session.completed
 *   customer.subscription.created / updated / deleted / paused / resumed
 *   invoice.paid / invoice.payment_failed
 *
 * Answers 200 once the record is saved, 400 for a bad signature (Stripe will not retry),
 * and 500 when saving fails, so Stripe retries later.
 */
export async function POST(request: NextRequest) {
  /* Billing is switched off (lib/billing/enabled): this route does not exist yet. */
  if (!billingEnabled()) return new NextResponse(null, { status: 404 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing signature." }, { status: 400 });
  }

  const payload = await request.text();

  let event;
  try {
    event = await getStripe().webhooks.constructEventAsync(payload, signature, webhookSecret());
  } catch {
    console.warn("[billing] webhook signature rejected");
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  const subscriptionId = subscriptionIdFromEvent(event);
  if (!subscriptionId) {
    // An event we are subscribed to but do not act on, or a one-off without a subscription.
    return NextResponse.json({ received: true });
  }

  try {
    const outcome = await syncSubscription(subscriptionId);
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
    console.error(`[billing] webhook ${event.type} failed: ${code}`);
    return NextResponse.json({ error: "Could not process event." }, { status: 500 });
  }
}
