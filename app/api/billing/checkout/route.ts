import { NextResponse, type NextRequest } from "next/server";

import { getSessionUser } from "@/lib/auth/session";
import { getBillingAccess } from "@/lib/billing/access";
import { ensureCustomer } from "@/lib/billing/customer";
import { isSameOrigin } from "@/lib/billing/same-origin";
import { appUrl, getStripe, monthlyPriceId } from "@/lib/billing/stripe";
import { billingEnabled } from "@/lib/billing/enabled";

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

  // Already paying: one subscription per trader. Send them to billing, not a second Checkout.
  const access = await getBillingAccess(user.uid);
  if (access.kind === "subscribed" || access.kind === "payment_issue") {
    return NextResponse.redirect(appUrl("/app/settings#billing"), 303);
  }

  try {
    const stripe = getStripe();
    const [customer, price] = await Promise.all([ensureCustomer(user), monthlyPriceId()]);

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      client_reference_id: user.uid,
      line_items: [{ price, quantity: 1 }],
      managed_payments: { enabled: true },
      metadata: { uid: user.uid },
      subscription_data: { metadata: { uid: user.uid } },
      success_url: appUrl("/app/settings?checkout=success&session_id={CHECKOUT_SESSION_ID}#billing"),
      cancel_url: appUrl("/app/settings?checkout=canceled#billing"),
    });

    if (!session.url) throw new Error("Checkout Session has no URL.");
    return NextResponse.redirect(session.url, 303);
  } catch (error) {
    // Stripe's own error type and code only: never a key, a customer email or a uid.
    const code =
      error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
    console.warn(`[billing] checkout failed: ${code}`);
    return NextResponse.redirect(appUrl("/app/settings?checkout=error#billing"), 303);
  }
}
